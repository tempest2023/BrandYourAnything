-- The prod table inherited the original dev check name via LIKE INCLUDING ALL.
alter table public.ba_dev_campaign_assets
  drop constraint ba_dev_campaign_assets_asset_type_check,
  add constraint ba_dev_campaign_assets_asset_type_check check (asset_type in ('laptop', 'anything', 'photo'));

alter table public.ba_dev_laptops
  add constraint ba_dev_photo_publication_check check (
    publish_parameters ->> 'assetType' is distinct from 'photo'
    or (photo_storage_path is not null
      and coalesce(publish_parameters -> 'displayMonths' in ('6'::jsonb, '12'::jsonb, '24'::jsonb), false))
  );

alter table public.ba_prod_campaign_assets
  drop constraint ba_dev_campaign_assets_asset_type_check,
  add constraint ba_prod_campaign_assets_asset_type_check check (asset_type in ('laptop', 'anything', 'photo'));

alter table public.ba_prod_laptops
  add constraint ba_prod_photo_publication_check check (
    publish_parameters ->> 'assetType' is distinct from 'photo'
    or (photo_storage_path is not null
      and coalesce(publish_parameters -> 'displayMonths' in ('6'::jsonb, '12'::jsonb, '24'::jsonb), false))
  );

alter table public.ba_dev_campaign_assets
  drop constraint ba_dev_campaign_assets_model_file_check;

alter table public.ba_dev_campaign_assets
  add constraint ba_dev_campaign_assets_model_file_check check (
    (asset_type in ('laptop', 'photo') and model_storage_path is null and model_file_name is null)
    or
    (asset_type = 'anything'
      and model_storage_path is not null
      and model_file_name is not null
      and (
        (
          model_storage_path ~* '^[a-f0-9]{16}/[a-f0-9-]{36}-[a-zA-Z0-9_-]+\.(glb|gltf|obj|fbx|stl|ply)$'
          and lower(model_file_name) ~ '\.(glb|gltf|obj|fbx|stl|ply)$'
        )
        or
        (model_storage_path, model_file_name) in (
          ('preset:tesla-model-3', 'tesla-model-3.glb'),
          ('preset:tesla-cybertruck', 'tesla-cybertruck.glb'),
          ('preset:flybridge-yacht', 'flybridge-yacht.glb'),
          ('preset:private-jet', 'private-jet.glb')
        )
      ))
  );

alter table public.ba_prod_campaign_assets
  drop constraint ba_prod_campaign_assets_model_file_check;

alter table public.ba_prod_campaign_assets
  add constraint ba_prod_campaign_assets_model_file_check check (
    (asset_type in ('laptop', 'photo') and model_storage_path is null and model_file_name is null)
    or
    (asset_type = 'anything'
      and model_storage_path is not null
      and model_file_name is not null
      and (
        (
          model_storage_path ~* '^[a-f0-9]{16}/[a-f0-9-]{36}-[a-zA-Z0-9_-]+\.(glb|gltf|obj|fbx|stl|ply)$'
          and lower(model_file_name) ~ '\.(glb|gltf|obj|fbx|stl|ply)$'
        )
        or
        (model_storage_path, model_file_name) in (
          ('preset:tesla-model-3', 'tesla-model-3.glb'),
          ('preset:tesla-cybertruck', 'tesla-cybertruck.glb'),
          ('preset:flybridge-yacht', 'flybridge-yacht.glb'),
          ('preset:private-jet', 'private-jet.glb')
        )
      ))
  );

-- Photo rectangles cannot be projected onto a replacement 3D mesh.
create function public.ba_preserve_photo_asset_type() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'auction_photo_layout_requires_photo';
end;
$$;
revoke all on function public.ba_preserve_photo_asset_type() from public, anon, authenticated, service_role;

create trigger preserve_photo_layout before update of asset_type on public.ba_dev_campaign_assets
  for each row when (old.asset_type = 'photo' and new.asset_type <> 'photo')
  execute function public.ba_preserve_photo_asset_type();

create trigger preserve_photo_layout before update of asset_type on public.ba_prod_campaign_assets
  for each row when (old.asset_type = 'photo' and new.asset_type <> 'photo')
  execute function public.ba_preserve_photo_asset_type();
