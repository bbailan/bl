-- =========================================================
-- BAILAN ID · Passkey 挑戰表（給 Edge Function 使用）
-- ---------------------------------------------------------
-- 挑戰（challenge）必須由後端產生並保管，是 WebAuthn 安全流程的核心。
-- 這張表只能由 service_role（Edge Function）存取，因此不開放給 authenticated。
-- =========================================================

create table if not exists public.passkey_challenges (
  id         uuid primary key default gen_random_uuid(),
  challenge  text        not null unique,
  email      text,
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  created_at timestamptz not null default now()
);

create index if not exists idx_passkey_challenges_created on public.passkey_challenges(created_at desc);

-- RLS 開啟但不放任何 authenticated policy → 使用者端完全無法存取
alter table public.passkey_challenges enable row level security;

-- 僅授予 service_role 完整權限（service_role 繞過 RLS，本授權是明確宣告）
grant usage on schema public to service_role;
grant select, insert, update, delete on public.passkey_challenges to service_role;

-- 定期清除過期挑戰（每 5 分鐘）
-- 建議在 Supabase Dashboard → Database → Extensions 啟用 pg_cron，
-- 或在 Edge Function 每次呼叫時順手清掉過期資料。

-- ---------- 檢查 RLS 是否生效（部署後驗證用） ----------
-- 測試 1：未登入 → 應為 401/403
--   curl -i "https://YOUR_PROJECT.supabase.co/rest/v1/profiles?select=*"
--
-- 測試 2：登入後讀自己的 → 應為 200
--   curl -i "https://YOUR_PROJECT.supabase.co/rest/v1/profiles?select=*&id=eq.<YOUR_USER_UUID>" \
--     -H "apikey: sb_publishable_xxx" \
--     -H "Authorization: Bearer YOUR_ACCESS_TOKEN"
--
-- 測試 3：讀不到他人資料 → 應回傳空陣列 []
--
-- 檢查所有表的 RLS 狀態（應全部為 true）
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
