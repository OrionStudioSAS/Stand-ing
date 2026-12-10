do $$
declare
  model record;
  original public.object_bank%rowtype;
  uploaded public.object_bank%rowtype;
  merged_dimensions jsonb;
  source_keys constant text[] := array[
    'size', 'sizeSource', 'format', 'fileSizeMb', 'folderName', 'materialUrl',
    'storageBucket', 'storageRoot', 'storagePath', 'storagePaths', 'materialPath',
    'thumbnailPath', 'textureCount', 'uploadedFiles'
  ];
  source_dimensions jsonb;
begin
  -- The uploaded models are production catalogue data, not local seed data.
  if not exists (
    select 1 from public.object_bank where type in (
      'asset-mur-led-signature-2m-spot-210-mxhikusa',
      'asset-mur-led-signature-2m-suspension-mxhil2td',
      'asset-mur-led-signature-3m-spot-210-mxhilaxx',
      'asset-mur-led-signature-3m-suspension-mxhilhvq',
      'asset-coffret-electrique-mxhikj6m',
      'asset-spot-led-blanc-30w-mxhilqod'
    )
  ) then return;
  end if;

  for model in select * from (values
    ('asset-mur-led-signature-2m-spot-210-mvghmqbr', 'asset-mur-led-signature-2m-spot-210-mxhikusa', true),
    ('asset-mur-led-signature-2m-suspension-mvghm8n8', 'asset-mur-led-signature-2m-suspension-mxhil2td', true),
    ('asset-mur-led-signature-3m-spot-210-mvhvgq4h', 'asset-mur-led-signature-3m-spot-210-mxhilaxx', true),
    ('asset-mur-led-signature-3m-suspension-mvhvgazp', 'asset-mur-led-signature-3m-suspension-mxhilhvq', true),
    ('asset-coffret-electrique-mwxsdy12', 'asset-coffret-electrique-mxhikj6m', false),
    ('asset-spot-led-blanc-30w-mqsb6xow', 'asset-spot-led-blanc-30w-mxhilqod', true)
  ) as pairs(old_type, upload_type, used_in_saved_scenes)
  loop
    select * into strict original from public.object_bank where type = model.old_type for update;
    select * into strict uploaded from public.object_bank where type = model.upload_type for update;
    if uploaded.model_url is null or uploaded.model_url !~* '\.glb$' or uploaded.dimensions->'size' is null then
      raise exception 'Missing replacement GLB for %', model.old_type;
    end if;
    select jsonb_object_agg(key, value) into source_dimensions
      from jsonb_each(uploaded.dimensions) where key = any(source_keys);
    merged_dimensions := (original.dimensions - source_keys) || source_dimensions;

    if model.used_in_saved_scenes then
      -- Keep the catalogue identity so saved scenes, pricing and artwork keep their links.
      update public.object_bank
        set model_url = uploaded.model_url, thumbnail_url = uploaded.thumbnail_url, dimensions = merged_dimensions
        where type = original.type;
      delete from public.object_bank where type = uploaded.type;
    else
      if exists (select 1 from public.scene_items i where strpos(to_jsonb(i)::text, original.type) > 0)
        or exists (select 1 from public.scenes where strpos(source_payload::text, original.type) > 0)
        or exists (select 1 from public.stand_preset_items i where strpos(to_jsonb(i)::text, original.type) > 0)
        or exists (select 1 from public.stand_presets where strpos(base_config::text, original.type) > 0)
        or exists (select 1 from public.packs where strpos(metadata::text, original.type) > 0)
        or exists (select 1 from public.salon_offers where strpos(metadata::text, original.type) > 0)
        or exists (select 1 from public.scene_bat_edits where strpos(edits::text, original.type) > 0) then
        raise exception 'Saved references to % require review', original.type;
      end if;

      update public.object_bank
        set label = original.label, is_active = original.is_active, dimensions = merged_dimensions
        where type = uploaded.type;

      -- Keep the child ID, placement and group-specific options; replace its embedded model.
      update public.object_bank as b
      set dimensions = jsonb_set(b.dimensions, '{children}', (
        select jsonb_agg(case when child->>'type' = original.type then
          child || jsonb_build_object('type', uploaded.type, 'modelUrl', uploaded.model_url,
            'modelSize', merged_dimensions->'size', 'materialUrl', merged_dimensions->'materialUrl',
            'dimensions', (coalesce(child->'dimensions', '{}'::jsonb) - source_keys) || source_dimensions)
          else child end order by position)
        from jsonb_array_elements(b.dimensions->'children') with ordinality as ch(child, position)
      ))
      where b.dimensions->'children' @> jsonb_build_array(jsonb_build_object('type', original.type));
      if exists (select 1 from public.object_bank as b where b.type <> original.type
        and (strpos(b.dimensions::text, to_jsonb(original.type)::text) > 0
          or strpos(b.dimensions::text, original.model_url) > 0)) then
        raise exception 'A catalogue reference still points to %', original.type;
      end if;
      delete from public.object_bank where type = original.type;
    end if;
  end loop;
end $$;
