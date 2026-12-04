-- =========================================================
-- BAILAN · 後端初始化（合併版）
-- 這是 sql/004_bootstrap.sql + sql/005_apps.sql 的串接
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上 → Run
-- 可重複執行，不會出錯
-- =========================================================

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

-- =========================================================
-- BAILAN · 第二階段資料表
-- CLOUD（檔案）/ KNOW（筆記）/ STORE（訂單）/ AI（對話與工作流）
-- 全部以 user_id 隔離，配額依 profiles.tier 控管
-- =========================================================

-- ---------- CLOUD：檔案 ----------
create table if not exists public.cloud_files (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  path         text not null,
  name         text not null,
  mime         text not null default 'application/octet-stream',
  size         bigint not null default 0,
  storage_path text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists cloud_files_user_idx on public.cloud_files(user_id);
create index if not exists cloud_files_path_idx on public.cloud_files(user_id, path);
create unique index if not exists cloud_files_unique on public.cloud_files(user_id, path);
create index if not exists cloud_files_updated_idx on public.cloud_files(user_id, updated_at desc);

-- ---------- KNOW：筆記 ----------
create table if not exists public.know_notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null default '',
  body       text not null default '',
  tags       text[] not null default '{}',
  public     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists know_notes_user_idx on public.know_notes(user_id);
create index if not exists know_notes_public_idx on public.know_notes(public) where public = true;

-- ---------- STORE：商品與訂單 ----------
create table if not exists public.store_products (
  id          uuid primary key default gen_random_uuid(),
  sku         text not null unique,
  name        text not null,
  description text not null default '',
  price_cents integer not null default 0,
  currency    text not null default 'HKD',
  stock       integer not null default -1,   -- -1 = 無限
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.store_orders (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  product_id    uuid references public.store_products(id) on delete set null,
  sku           text not null,
  name          text not null,
  amount_cents  integer not null default 0,
  currency      text not null default 'HKD',
  status        text not null default 'paid',
  license_key   text,
  invoice_no    text,
  created_at    timestamptz not null default now()
);
create index if not exists store_orders_user_idx on public.store_orders(user_id);

-- ---------- AI：對話與工作流 ----------
create table if not exists public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null default '',
  model      text not null default 'default',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_user_idx on public.ai_conversations(user_id);

create table if not exists public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  role            text not null check (role in ('user','assistant','system')),
  content         text not null default '',
  created_at      timestamptz not null default now()
);
create index if not exists ai_messages_conv_idx on public.ai_messages(conversation_id, created_at);

-- ---------- RLS：全部以 user_id 隔離 ----------
alter table public.cloud_files       enable row level security;
alter table public.know_notes       enable row level security;
alter table public.store_orders     enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages      enable row level security;

drop policy if exists cloud_files_own on public.cloud_files;
create policy cloud_files_own on public.cloud_files
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists know_notes_own on public.know_notes;
create policy know_notes_own on public.know_notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists know_notes_public_read on public.know_notes;
create policy know_notes_public_read on public.know_notes
  for select using (public = true);

drop policy if exists store_products_read on public.store_products;
create policy store_products_read on public.store_products
  for select using (active = true);
-- ⚠️ 必須啟用 RLS，否則上面的 policy 不會生效（authenticated 會繞過 active 條件讀到全部商品）
alter table public.store_products enable row level security;

drop policy if exists store_orders_own on public.store_orders;
create policy store_orders_own on public.store_orders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists ai_conversations_own on public.ai_conversations;
create policy ai_conversations_own on public.ai_conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists ai_messages_own on public.ai_messages;
create policy ai_messages_own on public.ai_messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- updated_at 自動更新 ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists cloud_files_touch on public.cloud_files;
create trigger cloud_files_touch before update on public.cloud_files
  for each row execute function public.touch_updated_at();

drop trigger if exists know_notes_touch on public.know_notes;
create trigger know_notes_touch before update on public.know_notes
  for each row execute function public.touch_updated_at();

drop trigger if exists ai_conversations_touch on public.ai_conversations;
create trigger ai_conversations_touch before update on public.ai_conversations
  for each row execute function public.touch_updated_at();


-- =========================================================
-- 授權（GRANT）
-- ---------------------------------------------------------
-- ⚠️ 少了這一段，前端就算通過 RLS 也會拿到
--    "permission denied for table ..."，所有第二階段功能都是壞的。
-- =========================================================
grant usage on schema public to authenticated, service_role;

-- 使用者自己的資料：完整 CRUD
grant select, insert, update, delete on public.cloud_files       to authenticated;
grant select, insert, update, delete on public.know_notes        to authenticated;
grant select, insert, update, delete on public.store_orders      to authenticated;
grant select, insert, update, delete on public.ai_conversations  to authenticated;
grant select, insert, update, delete on public.ai_messages       to authenticated;

-- 公開唯讀資料
grant select on public.store_products to authenticated;

-- 後端（Edge Function 用 service_role 走 REST API）
grant all on public.cloud_files       to service_role;
grant all on public.know_notes        to service_role;
grant all on public.store_products    to service_role;
grant all on public.store_orders      to service_role;
grant all on public.ai_conversations  to service_role;
grant all on public.ai_messages       to service_role;

-- sequence（uuid 用 gen_random_uuid，其實不需要，但留著無害）
grant usage, select on all sequences in schema public to authenticated, service_role;

-- ---------- 初始商品 ----------
insert into public.store_products (sku, name, description, price_cents, currency, stock)
values
  ('BAILAN-PRO-1M',   'BAILAN PRO · 1 個月',   '解鎖全部進階功能，1 個月訂閱。',            3800,  'HKD', -1),
  ('BAILAN-PRO-12M',  'BAILAN PRO · 12 個月',  '解鎖全部進階功能，年繳享 8 折。',            36500, 'HKD', -1),
  ('BAILAN-CLOUD-50', 'CLOUD 空間 · 50 GB',   '額外 50 GB 個人雲端儲存空間。',              4900,  'HKD', -1),
  ('BAILAN-CLOUD-200','CLOUD 空間 · 200 GB',  '額外 200 GB 個人雲端儲存空間。',             14900, 'HKD', -1),
  ('BAILAN-KNOW-1Y',  'KNOW 空間 · 1 年',     '額外 1 年知識庫容量與公開發布額度。',        9900,  'HKD', -1),
  ('BAILAN-AI-5K',    'AI 額度 · 5,000 次',   '5,000 次 AI 對話與自動化工作流執行額度。',    7900,  'HKD', -1),
  ('BAILAN-TOOLS-P',  'TOOLS 進階包 · 永久',  '解鎖批次處理、自動化排程與 API 存取。',       19900, 'HKD', -1)
on conflict (sku) do nothing;
