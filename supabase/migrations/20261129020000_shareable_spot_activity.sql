do $migration$
declare p text;
begin
  foreach p in array array['ba_dev', 'ba_prod'] loop
    execute format($sql$
      create table public.%1$I_spot_activity (
        spot_id uuid not null references public.%1$I_laptop_spots(id) on delete cascade,
        kind text not null check (kind in ('open', 'try_on')),
        session_id uuid not null,
        primary key (spot_id, kind, session_id)
      );
      alter table public.%1$I_spot_activity enable row level security;
      revoke all on public.%1$I_spot_activity from public, anon, authenticated;
      grant select, insert on public.%1$I_spot_activity to service_role;

      create function public.%1$I_record_spot_activity(p_slug text, p_position integer, p_kind text, p_session uuid)
      returns boolean language plpgsql security invoker set search_path = '' as $fn$
      declare target uuid;
      begin
        select s.id into target from public.%1$I_laptop_spots s
          join public.%1$I_laptops l on l.id = s.laptop_id
          where l.slug = p_slug and s.position = p_position;
        if target is null then return false; end if;
        insert into public.%1$I_spot_activity values (target, p_kind, p_session)
          on conflict do nothing;
        return true;
      end $fn$;

      create function public.%1$I_spot_activity_counts(p_auction uuid)
      returns table ("position" smallint, name text, opens bigint, try_ons bigint, deposits bigint)
      language sql stable security invoker set search_path = '' as $fn$
        select s.position, s.name, e.opens, e.try_ons,
          (select count(*) from public.%1$I_laptop_bid_payments p
           where p.laptop_id = s.laptop_id and p.spot_position = s.position
             and p.stripe_payment_intent_id is not null
             and p.status in ('paid','accepted','refund_pending','refunded'))
        from public.%1$I_laptop_spots s
        cross join lateral (
          select count(*) filter (where kind = 'open') as opens,
                 count(*) filter (where kind = 'try_on') as try_ons
          from public.%1$I_spot_activity where spot_id = s.id
        ) e
        where s.laptop_id = p_auction order by s.position
      $fn$;
      revoke all on function public.%1$I_record_spot_activity(text,integer,text,uuid),
        public.%1$I_spot_activity_counts(uuid) from public, anon, authenticated;
      grant execute on function public.%1$I_record_spot_activity(text,integer,text,uuid),
        public.%1$I_spot_activity_counts(uuid) to service_role;
    $sql$, p);
  end loop;
end $migration$;
