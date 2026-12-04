-- =========================================================
-- BAILAN ID · 一鍵初始化（把 001 + 003 合併成一份）
-- ---------------------------------------------------------
-- 用法：Supabase Dashboard → SQL Editor → New query → 貼上全文 → Run
-- 特性：全部使用 if not exists / drop policy if exists，可重複執行
-- =========================================================

-- ---------- 1. profiles：會員主檔 ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text        not null default '',
  display_name  text        not null default '',
  avatar_url    text,
  member_no     text        not null default '',
  tier          text        not null default 'free',
  services      jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_login_at timestamptz
);

create index if not exists idx_profiles_member_no on public.profiles(member_no);
create index if not exists idx_profiles_tier      on public.profiles(tier);
create index if not exists idx_profiles_created   on public.profiles(created_at desc);

-- member_no 唯一（用 unique index 避免既有資料衝突時整段失敗）
create unique index if not exists uq_profiles_member_no
  on public.profiles(member_no) where member_no <> '';

alter table public.profiles enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using ((select auth.uid()) = id);

-- ---------- 2. passkeys：WebAuthn 憑證 ----------
create table if not exists public.passkeys (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid        not null references auth.users(id) on delete cascade,
  credential_id  text        not null unique,
  public_key     bytea       not null,
  counter        bigint      not null default 0,
  transports     text[]      not null default '{}',
  device_name    text        not null default '',
  aaguid         text,
  alg            bigint      not null default -7,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz
);

-- 相容舊結構：若表已存在但缺 alg 欄位則補上
alter table public.passkeys add column if not exists alg bigint not null default -7;

create index if not exists idx_passkeys_user_id on public.passkeys(user_id);
create index if not exists idx_passkeys_cred_id on public.passkeys(credential_id);

alter table public.passkeys enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.passkeys to authenticated;

drop policy if exists "passkeys_select_own" on public.passkeys;
create policy "passkeys_select_own" on public.passkeys
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "passkeys_insert_own" on public.passkeys;
create policy "passkeys_insert_own" on public.passkeys
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "passkeys_update_own" on public.passkeys;
create policy "passkeys_update_own" on public.passkeys
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "passkeys_delete_own" on public.passkeys;
create policy "passkeys_delete_own" on public.passkeys
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------- 3. login_events：登入稽核 ----------
create table if not exists public.login_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  method     text        not null default 'password',
  user_agent text,
  ip_hash    text,
  success    boolean     not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_login_events_user    on public.login_events(user_id);
create index if not exists idx_login_events_created on public.login_events(created_at desc);

alter table public.login_events enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.login_events to authenticated;

drop policy if exists "login_events_select_own" on public.login_events;
create policy "login_events_select_own" on public.login_events
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "login_events_insert_own" on public.login_events;
create policy "login_events_insert_own" on public.login_events
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "login_events_update_own" on public.login_events;
create policy "login_events_update_own" on public.login_events
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "login_events_delete_own" on public.login_events;
create policy "login_events_delete_own" on public.login_events
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------- 4. passkey_challenges：後端專用（前端完全不可存取） ----------
create table if not exists public.passkey_challenges (
  id         uuid primary key default gen_random_uuid(),
  challenge  text        not null unique,
  email      text,
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  created_at timestamptz not null default now()
);

create index if not exists idx_passkey_challenges_created on public.passkey_challenges(created_at desc);

alter table public.passkey_challenges enable row level security;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.passkey_challenges to service_role;

-- ---------- 5. 新使用者自動建立 profile ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, member_no, tier, services)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'display_name',
             split_part(coalesce(new.email,'user'), '@', 1)),
    'BL-' || lpad((abs(hashtext(coalesce(new.id::text,'seed'))::bigint) % 1000000)::text, 6, '0'),
    'free',
    '{"id": true, "tools": true}'::jsonb
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 補建既有使用者（若在建立 trigger 之前就已註冊）
insert into public.profiles (id, email, display_name, member_no, tier, services)
select
  u.id,
  coalesce(u.email,''),
  coalesce(u.raw_user_meta_data ->> 'display_name', split_part(coalesce(u.email,'user'), '@', 1)),
  'BL-' || lpad((abs(hashtext(u.id::text)::bigint) % 1000000)::text, 6, '0'),
  'free',
  '{"id": true, "tools": true}'::jsonb
from auth.users u
on conflict (id) do nothing;

-- ---------- 6. updated_at 自動更新 ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- 7. 驗收查詢（執行後看這張表，rowsecurity 應全為 true） ----------
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
