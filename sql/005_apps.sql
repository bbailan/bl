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
