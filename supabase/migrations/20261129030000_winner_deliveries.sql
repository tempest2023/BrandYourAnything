-- The API supplies verified identity. Browser roles cannot call these functions.
do $migration$
declare
  prefix text;
  routine regprocedure;
begin
  foreach prefix in array array['ba_dev', 'ba_prod'] loop
    execute replace($ddl$
      create table public.PREFIX_deliveries (
        bid_id uuid primary key references public.PREFIX_laptop_bids(id) on delete cascade,
        revision integer not null default 0,
        artwork bytea check (octet_length(artwork) between 1 and 1048576),
        approved_at timestamptz check (approved_at is null or artwork is not null),
        photo bytea check (photo is null or (octet_length(photo) between 1 and 1048576 and approved_at is not null)),
        received_at timestamptz check (received_at is null or photo is not null)
      );
      alter table public.PREFIX_deliveries enable row level security;
      revoke all on public.PREFIX_deliveries from public, anon, authenticated;
      grant select, insert, update on public.PREFIX_deliveries to service_role;
    $ddl$, 'PREFIX', prefix);

    execute replace($ddl$
      create function public.PREFIX_delivery_list(p_slug text, p_user uuid, p_email text, p_hashes text[])
      returns table (bid_id uuid, "position" smallint, title text, spot_name text, brand text,
        total bigint, deposit bigint, seller boolean, buyer boolean, revision integer,
        has_artwork boolean, approved_at timestamptz, has_photo boolean, received_at timestamptz)
      language plpgsql security invoker set search_path = '' as $fn$
      begin
        -- Wait for any settlement already in flight at the closing deadline.
        perform 1 from public.PREFIX_laptops a where a.slug = p_slug
          and (a.status = 'closed' or a.auction_closes_at <= clock_timestamp()) for share;
        if not found then return; end if;
        return query
        select b.id, s.position, a.title, s.name, b.bidder_name,
          b.amount_cents, b.deposit_amount_cents, roles.seller, roles.buyer,
          coalesce(d.revision, 0), d.artwork is not null, d.approved_at,
          d.photo is not null, d.received_at
        from public.PREFIX_laptops a
        join public.PREFIX_laptop_spots s on s.laptop_id = a.id
        join public.PREFIX_laptop_bids b on b.spot_id = s.id and b.laptop_id = a.id and b.amount_cents = s.current_bid_cents
        left join public.PREFIX_deliveries d on d.bid_id = b.id
        cross join lateral (select
          coalesce(a.owner_user_id = p_user or a.manager_key_hash = any(p_hashes), false) as seller,
          coalesce(lower(trim(b.bidder_email)) = p_email, false) as buyer
        ) roles
        where a.slug = p_slug and (roles.seller or roles.buyer)
          and (b.stripe_payment_intent_id is null or exists (
            select 1 from public.PREFIX_laptop_bid_payments p where p.accepted_bid_id = b.id
            and p.stripe_payment_intent_id = b.stripe_payment_intent_id and p.status = 'accepted'
          ))
        order by s.position;
      end
      $fn$;
    $ddl$, 'PREFIX', prefix);

    execute replace($ddl$
      create function public.PREFIX_delivery_media(p_slug text, p_user uuid, p_email text, p_hashes text[],
        p_position integer, p_kind text, p_revision integer)
      returns text language sql security invoker set search_path = '' as $fn$
        select encode(case p_kind when 'artwork' then d.artwork when 'photo' then d.photo end, 'base64')
        from public.PREFIX_delivery_list(p_slug, p_user, p_email, p_hashes) w
        join public.PREFIX_deliveries d on d.bid_id = w.bid_id
        where w.position = p_position and d.revision = p_revision
      $fn$;
    $ddl$, 'PREFIX', prefix);

    execute replace($ddl$
      create function public.PREFIX_delivery_update(p_slug text, p_user uuid, p_email text, p_hashes text[],
        p_position integer, p_revision integer, p_action text, p_image text)
      returns text language plpgsql security invoker set search_path = '' as $fn$
      declare
        w record;
        d public.PREFIX_deliveries%rowtype;
      begin
        select * into w from public.PREFIX_delivery_list(p_slug, p_user, p_email, p_hashes) where position = p_position;
        if not found then return 'missing'; end if;
        if (p_action in ('artwork','receive') and not w.buyer)
          or (p_action in ('approve','photo') and not w.seller) then return 'forbidden'; end if;
        insert into public.PREFIX_deliveries (bid_id) values (w.bid_id) on conflict do nothing;
        select * into strict d from public.PREFIX_deliveries where bid_id = w.bid_id for update;
        if d.revision <> p_revision then return 'stale'; end if;
        if p_action = 'artwork' and p_image is not null and d.approved_at is null then
          update public.PREFIX_deliveries set artwork = decode(p_image, 'base64'), revision = revision + 1 where bid_id = w.bid_id;
        elsif p_action = 'approve' and d.artwork is not null and d.approved_at is null then
          update public.PREFIX_deliveries set approved_at = clock_timestamp(), revision = revision + 1 where bid_id = w.bid_id;
        elsif p_action = 'photo' and p_image is not null and d.approved_at is not null and d.photo is null then
          update public.PREFIX_deliveries set photo = decode(p_image, 'base64'), revision = revision + 1 where bid_id = w.bid_id;
        elsif p_action = 'receive' and d.photo is not null and d.received_at is null then
          update public.PREFIX_deliveries set received_at = clock_timestamp(), revision = revision + 1 where bid_id = w.bid_id;
        else
          return 'stage';
        end if;
        return 'ok';
      end
      $fn$;
    $ddl$, 'PREFIX', prefix);

    foreach routine in array array[
      (prefix || '_delivery_list(text,uuid,text,text[])')::regprocedure,
      (prefix || '_delivery_media(text,uuid,text,text[],integer,text,integer)')::regprocedure,
      (prefix || '_delivery_update(text,uuid,text,text[],integer,integer,text,text)')::regprocedure
    ] loop
      execute format('revoke all on function %s from public, anon, authenticated', routine);
      execute format('grant execute on function %s to service_role', routine);
    end loop;
  end loop;
end
$migration$;
notify pgrst, 'reload schema';
