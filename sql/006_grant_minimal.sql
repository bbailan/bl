-- =========================================================
-- BAILAN · 006 · 授權收斂（最小權限）
-- ---------------------------------------------------------
-- 背景：ALL_in_one.sql 的收尾用了 `grant ... on all tables` 系列，
--       會把 profiles / passkeys / login_events / passkey_challenges
--       一併放大到 TRUNCATE / REFERENCES / TRIGGER。
-- 這支把 authenticated 的權限收回到「前端實際需要的那些」。
-- 可重複執行。
-- =========================================================

-- ---------- 1. 會員相關：收回後逐一給最小權限 ----------
revoke all on public.profiles,
              public.passkeys,
              public.login_events,
              public.passkey_challenges
  from authenticated, anon;

-- profiles：只能讀自己、改自己（RLS 會再篩一層）
grant select, update on public.profiles    to authenticated;

-- passkeys：前端登記新憑證、刪除舊憑證（challenge 驗證在後端）
grant select, insert, delete on public.passkeys to authenticated;

-- login_events：只能看自己的登入紀錄，寫入一律走 service_role
grant select on public.login_events        to authenticated;

-- passkey_challenges：不給任何前端權限（只允許 service_role）

-- ---------- 2. 產品線資料表：保留 CRUD，但拿掉 DDL 級權限 ----------
revoke truncate, references, trigger
  on public.cloud_files,
     public.know_notes,
     public.store_orders,
     public.ai_conversations,
     public.ai_messages,
     public.store_products
  from authenticated;

-- ---------- 3. anon 角色：public schema 完全唯讀以外一律收回 ----------
revoke all on all tables in schema public from anon;

-- ---------- 4. 驗收（執行後看這張表） ----------
select c.relname as tbl,
       c.relrowsecurity as rls,
       coalesce(array_to_string(array(
         select privilege_type from information_schema.role_table_grants g
         where g.table_name = c.relname and g.grantee = 'authenticated'
         order by 1), ','), '-') as authenticated_grants
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;
