do $$
declare
  old_types text[] := array[
    'asset-tabouret-tulipe-blanc-mufl2h4h',
    'asset-tabouret-tulipe-noir-mufl33pb'
  ];
  new_types text[] := array[
    'asset-tabouret-tulipe-blanc-mxhim0fc',
    'asset-tabouret-tulipe-mx7jxgig'
  ];
  group_type constant text := 'variant-group-chaise-uni-c4-copie-mugqeo8l';
  source_keys constant text[] := array[
    'size', 'sizeSource', 'format', 'fileSizeMb', 'folderName', 'materialUrl',
    'storageBucket', 'storageRoot', 'storagePath', 'storagePaths', 'materialPath',
    'thumbnailPath', 'textureCount', 'uploadedFiles'
  ];
  old_refs text := array_to_string(old_types, '|');
  group_dimensions jsonb;
  affected int;
begin
  -- The catalogue is managed in production and is not part of local seed data.
  if not exists (select 1 from public.object_bank where type = any(old_types)) then
    return;
  end if;

  perform 1 from public.object_bank
    where type = any(old_types || new_types || array[group_type])
    order by type for update;
  select dimensions into strict group_dimensions from public.object_bank where type = group_type;
  if not coalesce(group_dimensions->>'isVariantGroup' = 'true'
      and (group_dimensions->'variantAssetTypes') ?& old_types, false) then
    raise exception 'Unexpected Tulipe variant group';
  end if;

  -- Abort rather than orphan a scene or another group if the data has changed.
  if exists (select 1 from public.object_bank where type <> group_type and not (type = any(old_types)) and dimensions::text ~ old_refs)
    or exists (select 1 from public.scene_items as item where to_jsonb(item)::text ~ old_refs)
    or exists (select 1 from public.scenes where source_payload::text ~ old_refs)
    or exists (select 1 from public.stand_preset_items as item where to_jsonb(item)::text ~ old_refs)
    or exists (select 1 from public.stand_presets where base_config::text ~ old_refs)
    or exists (select 1 from public.scene_bat_edits where edits::text ~ old_refs)
    or exists (select 1 from public.packs where metadata::text ~ old_refs)
    or exists (select 1 from public.salon_offers where metadata::text ~ old_refs) then
    raise exception 'Existing Tulipe references require review before replacing these objects';
  end if;

  -- Copy the business settings but retain the v2 geometry, files and thumbnail.
  update public.object_bank as target
  set label = original.label,
      is_active = original.is_active,
      dimensions = (original.dimensions - source_keys) || coalesce((
        select jsonb_object_agg(key, value)
        from jsonb_each(target.dimensions)
        where key = any(source_keys)
      ), '{}'::jsonb)
  from unnest(old_types, new_types) as mapping(old_type, new_type)
  join public.object_bank as original on original.type = mapping.old_type
  where target.type = mapping.new_type
    and target.model_url is not null;
  get diagnostics affected = row_count;
  if affected <> 2 then
    raise exception 'Both original and replacement Tulipe models are required';
  end if;

  -- Both the variant list and the colour choices refer to the asset types.
  for i in 1..array_length(old_types, 1) loop
    group_dimensions := replace(
      group_dimensions::text, to_jsonb(old_types[i])::text, to_jsonb(new_types[i])::text
    )::jsonb;
  end loop;
  update public.object_bank set dimensions = group_dimensions where type = group_type;
  if group_dimensions::text ~ old_refs then
    raise exception 'A Tulipe variant still points to an old model';
  end if;

  delete from public.object_bank where type = any(old_types);
end $$;
