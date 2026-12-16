update public.monday_sources
set mapping = coalesce(mapping, '{}'::jsonb) || '{"sync_all_groups": true}'::jsonb
where board_id::text = '18410370871'
  and lower(trim(offer)) = 'signature'
  and mapping->>'salon_from_group' = 'true'
  and is_active;
