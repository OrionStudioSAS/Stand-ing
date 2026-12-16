create table public.scene_bat_feedback (
  id uuid primary key default gen_random_uuid(),
  scene_id text not null references public.scenes(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved boolean not null default false
);

create index scene_bat_feedback_scene_date_idx on public.scene_bat_feedback (scene_id, created_at desc);
alter table public.scene_bat_feedback enable row level security;
revoke all on public.scene_bat_feedback from anon, authenticated;
grant select, insert (scene_id, body), update (resolved) on public.scene_bat_feedback to authenticated;
create policy bat_feedback_read on public.scene_bat_feedback for select to authenticated using ((select private.is_admin()));
create policy bat_feedback_add on public.scene_bat_feedback for insert to authenticated
  with check ((select private.is_admin()) and author_id = (select auth.uid()));
create policy bat_feedback_resolve on public.scene_bat_feedback for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table public.admin_test_members (
  email text primary key check (email = lower(btrim(email)) and email ~ '^[^ @]+@[^ @]+[.][^ @]+$')
);
alter table public.admin_test_members enable row level security;
revoke all on public.admin_test_members from anon, authenticated;
grant select, insert, delete on public.admin_test_members to authenticated;
create policy test_members_read on public.admin_test_members for select to authenticated using ((select private.is_admin()));
create policy test_members_add on public.admin_test_members for insert to authenticated with check ((select private.is_scene_configuration_admin()));
create policy test_members_remove on public.admin_test_members for delete to authenticated using ((select private.is_scene_configuration_admin()));

-- Only the public placement rule is exposed here, never the salon's internal configuration.
create table public.salon_hanging_settings (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  setback_mm integer not null check (setback_mm between 0 and 3000)
);
alter table public.salon_hanging_settings enable row level security;
revoke all on public.salon_hanging_settings from anon, authenticated;
grant select, insert, update on public.salon_hanging_settings to authenticated;
create policy hanging_settings_read on public.salon_hanging_settings for select to authenticated using (true);
create policy hanging_settings_insert on public.salon_hanging_settings for insert to authenticated
  with check ((select private.is_scene_configuration_admin()));
create policy hanging_settings_update on public.salon_hanging_settings for update to authenticated
  using ((select private.is_scene_configuration_admin())) with check ((select private.is_scene_configuration_admin()));
