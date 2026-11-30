-- Exhibitors read the base scene (BO) of their own stand, so included objects follow it:
-- an object removed from the base scene is no longer shown as included.
drop policy if exists "exhibitor read own scene preset" on public.stand_presets;
create policy "exhibitor read own scene preset"
on public.stand_presets for select to authenticated
using (
  exists (
    select 1 from public.scenes s
    where s.base_preset_id = stand_presets.id
      and (
        ((select private.current_email()) <> '' and lower(s.client_email) = (select private.current_email()))
        or (select private.is_scene_collaborator(s.id))
      )
  )
);

drop policy if exists "exhibitor read own scene preset items" on public.stand_preset_items;
create policy "exhibitor read own scene preset items"
on public.stand_preset_items for select to authenticated
using (
  exists (
    select 1 from public.scenes s
    where s.base_preset_id = stand_preset_items.preset_id
      and (
        ((select private.current_email()) <> '' and lower(s.client_email) = (select private.current_email()))
        or (select private.is_scene_collaborator(s.id))
      )
  )
);

-- Locked scenes are served by this RPC: include the base scene objects too.
create or replace function private.read_locked_configurator_scene(p_share_token text, p_scene_id text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when p_share_token is null then
    jsonb_build_object('status', s.status, 'client_status', s.client_status,
      'exhibitor_view_only', s.source_payload->'exhibitor_view_only',
      'exhibitor_view_only_updated_at', s.source_payload->'exhibitor_view_only_updated_at')
  else
    to_jsonb(s) || jsonb_build_object(
      'scene_items', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at, i.id) from public.scene_items i where i.scene_id = s.id), '[]'::jsonb),
      'scene_files', coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at, f.id) from public.scene_files f where f.scene_id = s.id), '[]'::jsonb),
      'stand_presets', (select jsonb_build_object(
        'base_config', p.base_config,
        'stand_preset_items', coalesce((select jsonb_agg(jsonb_build_object('type', pi.type, 'included', pi.included, 'config', pi.config))
          from public.stand_preset_items pi where pi.preset_id = p.id), '[]'::jsonb)
      ) from public.stand_presets p where p.id = s.base_preset_id),
      'salon_offers', (select jsonb_build_object('metadata', o.metadata) from public.salon_offers o where o.id = s.offer_id))
  end
  from public.scenes s
  where (select auth.uid()) is not null
    and ((p_scene_id is null and s.share_token = p_share_token) or (p_share_token is null and s.id = p_scene_id))
    and not private.scene_configuration_editable(s.status, s.client_status, s.source_payload)
    and (lower(s.client_email) = (select private.current_email()) or (select private.is_scene_collaborator(s.id)));
$$;
revoke all on function private.read_locked_configurator_scene(text, text) from public, anon;
grant execute on function private.read_locked_configurator_scene(text, text) to authenticated;
