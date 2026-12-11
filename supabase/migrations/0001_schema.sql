-- Tote Tracker — full Supabase schema (applied to project lqjgvpnkzhsrpusqnwkc)

-- ── Profiles + roles ────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text not null default '',
  role text not null default 'viewer' check (role in ('admin','editor','viewer')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()) = 'admin', false);
$$;
create or replace function public.is_editor()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()) in ('editor','admin'), false);
$$;

-- First user becomes admin; others take metadata role (default viewer)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare user_count int; desired_role text;
begin
  select count(*) into user_count from public.profiles;
  desired_role := coalesce(new.raw_user_meta_data->>'role', 'viewer');
  if desired_role not in ('admin','editor','viewer') then desired_role := 'viewer'; end if;
  if user_count = 0 then desired_role := 'admin'; end if;
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), desired_role);
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create policy profiles_select_self on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_update_admin on public.profiles for update using (public.is_admin()) with check (public.is_admin());
create policy profiles_delete_admin on public.profiles for delete using (public.is_admin() and id <> auth.uid());

-- ── Core data ───────────────────────────────────────────────────────────────
create table if not exists public.totes (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  location text,
  tags jsonb not null default '[]'::jsonb,
  share_token uuid unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  tote_id uuid not null references public.totes(id) on delete cascade,
  name text not null,
  quantity integer not null default 1 check (quantity > 0),
  notes text
);
create index if not exists items_tote_id_idx on public.items(tote_id);
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  tote_id uuid not null references public.totes(id) on delete cascade,
  path text not null,
  created_at timestamptz not null default now()
);
create index if not exists photos_tote_id_idx on public.photos(tote_id);
create table if not exists public.settings (key text primary key, value text not null);
insert into public.settings (key, value) values ('open_registration','false') on conflict (key) do nothing;

create or replace function public.touch_tote_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  update public.totes set updated_at = now() where id = coalesce(new.tote_id, old.tote_id);
  return coalesce(new, old);
end; $$;
create trigger items_touch_tote after insert or update or delete on public.items
  for each row execute function public.touch_tote_updated_at();

alter table public.totes enable row level security;
alter table public.items enable row level security;
alter table public.photos enable row level security;
alter table public.settings enable row level security;

create policy totes_select on public.totes for select to authenticated using (true);
create policy totes_insert on public.totes for insert to authenticated with check (public.is_editor());
create policy totes_update on public.totes for update to authenticated using (public.is_editor()) with check (public.is_editor());
create policy totes_delete on public.totes for delete to authenticated using (public.is_editor());
create policy items_select on public.items for select to authenticated using (true);
create policy items_insert on public.items for insert to authenticated with check (public.is_editor());
create policy items_update on public.items for update to authenticated using (public.is_editor()) with check (public.is_editor());
create policy items_delete on public.items for delete to authenticated using (public.is_editor());
create policy photos_select on public.photos for select to authenticated using (true);
create policy photos_insert on public.photos for insert to authenticated with check (public.is_editor());
create policy photos_delete on public.photos for delete to authenticated using (public.is_editor());
create policy settings_select on public.settings for select to authenticated using (true);
create policy settings_update on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy settings_insert on public.settings for insert to authenticated with check (public.is_admin());

-- ── Public sharing + registration check ─────────────────────────────────────
create or replace function public.get_shared_tote(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when t.id is null then null else jsonb_build_object(
    'id', t.id, 'label', t.label, 'location', t.location, 'tags', t.tags,
    'created_at', t.created_at, 'updated_at', t.updated_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'quantity', i.quantity, 'notes', i.notes) order by i.name)
      from public.items i where i.tote_id = t.id), '[]'::jsonb)
  ) end from public.totes t where t.share_token = p_token;
$$;
revoke all on function public.get_shared_tote(uuid) from public;
grant execute on function public.get_shared_tote(uuid) to anon, authenticated;

create or replace function public.registration_open()
returns boolean language sql stable security definer set search_path = public as $$
  select (select count(*) from public.profiles) = 0
      or coalesce((select value from public.settings where key = 'open_registration'), 'false') = 'true';
$$;
revoke all on function public.registration_open() from public;
grant execute on function public.registration_open() to anon, authenticated;

-- ── Storage bucket for scan photos ──────────────────────────────────────────
insert into storage.buckets (id, name, public) values ('tote-photos','tote-photos', false)
  on conflict (id) do nothing;
create policy "tote_photos_read"   on storage.objects for select to authenticated using (bucket_id = 'tote-photos');
create policy "tote_photos_insert" on storage.objects for insert to authenticated with check (bucket_id = 'tote-photos' and public.is_editor());
create policy "tote_photos_delete" on storage.objects for delete to authenticated using (bucket_id = 'tote-photos' and public.is_editor());

-- ── Hardening ───────────────────────────────────────────────────────────────
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.touch_tote_updated_at() from public, anon, authenticated;
revoke all on function public.is_admin() from anon;
revoke all on function public.is_editor() from anon;
