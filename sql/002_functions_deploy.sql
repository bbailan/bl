-- =========================================================
-- BAILAN ID · Edge Function 部署指令（Supabase CLI）
-- ---------------------------------------------------------
-- 這份 SQL 不是給 SQL Editor 跑的，是給 Terminal 跑的。
-- 執行前必須先在環境變數設定 secret（絕對不要寫進這裡或 commit）：
--
--   supabase secrets set TURNSTILE_SECRET_KEY=你的_TURNSTILE_SECRET
--   supabase secrets set SUPABASE_URL=https://xxxx.supabase.co
--   supabase secrets set SUPABASE_ANON_KEY=sb_publishable_xxx
--
-- 然後部署：
--   supabase functions deploy captcha-verify
--   supabase functions deploy passkey-register
--   supabase functions deploy passkey-login
--
-- ⚠️ secret key 只能放在這裡（後端環境變數）。
--    絕對不可以出現在 index.html / auth.js / config.js / GitHub Pages。
-- =========================================================

-- 檢查 Edge Function 是否已被授權呼叫（verify_jwt 設為 false 時要手動驗 token）
-- Supabase Dashboard → Edge Functions → 點擊函式 → 檢查 Authorization 標頭
select * from pg_stat_statements limit 0;   -- 無輸出屬正常，這只是佔位檢查點

-- 建議：把網域白名單記錄在這裡，部署時參考
-- Turnstile 允許的 hostname：
--   - 專案站：USERNAME.github.io
--   - 根網址：USERNAME.github.io
--   - 本機開發：localhost
