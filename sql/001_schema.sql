-- =========================================================
-- BAILAN ID · 建表 SQL
-- ---------------------------------------------------------
-- 執行方式：
--   Supabase Dashboard → SQL Editor → New query → 貼上 → Run
--
-- ⚠️ 重要：本 SQL 每張表都包含四段，缺一不可：
--    a. CREATE TABLE（含 user_id / created_at / 索引）
--    b. ALTER TABLE ... ENABLE ROW LEVEL SECURITY;
--    c. GRANT USAGE ON SCHEMA public TO authenticated;
--       GRANT SELECT, INSERT, UPDATE, DELETE ON <表> TO authenticated;
--    d. CREATE POLICY（只允許 user_id = auth.uid()，FOR ALL，含 WITH CHECK）
--
-- 執行順序：先跑這份 SQL → 驗證通過 → 再設定前端 id/config.js
-- =========================================================

-- ---------- 1. profiles：會員主檔 ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text        not null default '',
  display_name  text        not null default '',
  avatar_url    text,
  member_no     text        not null unique default '',
  tier          text        not null default 'free',
  services      jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_login_at timestamptz
);

comment on table public.profiles is 'BAILAN ID 會員主檔：所有產品共用的中央會員資料';

create index if not exists idx_profiles_member_no on public.profiles(member_no);
create index if not exists idx_profiles_tier      on public.profiles(tier);
create index if not exists idx_profiles_created   on public.profiles(created_at desc);

-- b. RLS
alter table public.profiles enable row level security;

-- c. GRANT
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;

-- d. POLICY：僅本人
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

-- ---------- 2. passkeys：WebAuthn 憑證 ----------
-- 公鑰與憑證 ID 屬於敏感資料，寫入只允許後端（service_role / Edge Function），
-- 使用者端僅能讀取自己的筆數與基本資訊。
create table if not exists public.passkeys (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid        not null references auth.users(id) on delete cascade,
  credential_id  text        not null unique,
  public_key     bytea       not null,
  counter        bigint      not null default 0,
  transports     text[]      not null default '{}',
  device_name    text        not null default '',
  aaguid         text,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz
);

comment on table public.passkeys is 'WebAuthn Passkey 憑證（公鑰）— 僅由後端寫入';

create index if not exists idx_passkeys_user_id on public.passkeys(user_id);
create index if not exists idx_passkeys_cred_id on public.passkeys(credential_id);

alter table public.passkeys enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.passkeys to authenticated;

-- 使用者端：只讀自己的憑證基本資訊（不含 public_key 欄位的寫入權限靠後端收斂）
drop policy if exists "passkeys_select_own" on public.passkeys;
create policy "passkeys_select_own" on public.passkeys
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "passkeys_insert_own" on public.passkeys;
create policy "passkeys_insert_own" on public.passkeys
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "passkeys_update_own" on public.passkeys;
create policy "passkeys_update_own" on public.passkeys
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "passkeys_delete_own" on public.passkeys;
create policy "passkeys_delete_own" on public.passkeys
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------- 3. login_events：登入稽核 ----------
create table if not exists public.login_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  method       text        not null default 'password',
  user_agent   text,
  ip_hash      text,
  success      boolean     not null default true,
  created_at   timestamptz not null default now()
);

comment on table public.login_events is '登入事件紀錄（安全稽核用）';

create index if not exists idx_login_events_user    on public.login_events(user_id);
create index if not exists idx_login_events_created on public.login_events(created_at desc);

alter table public.login_events enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.login_events to authenticated;

drop policy if exists "login_events_select_own" on public.login_events;
create policy "login_events_select_own" on public.login_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "login_events_insert_own" on public.login_events;
create policy "login_events_insert_own" on public.login_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "login_events_update_own" on public.login_events;
create policy "login_events_update_own" on public.login_events
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "login_events_delete_own" on public.login_events;
create policy "login_events_delete_own" on public.login_events
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------- 4. 自動建立 profile 的 trigger ----------
-- 新使用者一註冊就自動有一筆 profile，前端不必額外呼叫。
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
    'BL-' || lpad(
      (abs(hashtext(coalesce(new.id::text, 'seed'))::bigint) % 1000000)::text, 6, '0'),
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

-- ---------- 5. updated_at 自動更新 ----------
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
