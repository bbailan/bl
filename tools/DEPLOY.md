# BAILAN · 後端部署指引（Supabase）

> 狀態：**✅ 已於 2026-12-04 全部部署完成並驗證通過**
> 專案：`uvrtwknwoodgvywvztgv`（ap-northeast-1 · ACTIVE_HEALTHY）
> 線上入口：<https://bbailan.github.io/bl/app/>
>
> 這份文件留作日後更新用。重跑 `./tools/deploy.sh` 是安全的（全部可重複執行）。

---

## 現況盤點（已部署並驗證）

| 項目 | 狀態 | 說明 |
|---|---|---|
| GitHub Pages（官網 + Web App） | ✅ 已上線 | `https://bbailan.github.io/bl/` · `https://bbailan.github.io/bl/app/` |
| `profiles` / `passkeys` / `login_events` / `passkey_challenges` | ✅ 已建 | RLS 啟用 |
| `cloud_files` / `know_notes` / `store_products` / `store_orders` / `ai_conversations` / `ai_messages` | ✅ 已建 | RLS 啟用 |
| `passkey` / `passkey-login` / `captcha-verify` / `apps-api` | ✅ ACTIVE | v14 / v4 / v4 / v4 |
| 初始商品 | ✅ 7 筆 | `store_products` |
| Secrets | ✅ | `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` / `WEBAUTHN_RP_ID` / `WEBAUTHN_RP_NAME` / `WEBAUTHN_ORIGINS` / `TURNSTILE_SECRET_KEY` / `CAPTCHA_PROVIDER` |

---

## 方式 A · 一鍵腳本（最快，5 分鐘）

### 1. 產生 Supabase Access Token

開啟 <https://supabase.com/dashboard/account/tokens> → 點 **Generate new token** → 複製。

> 這串 token 等於你 Supabase 帳號的管理權限。**部署完請回同一頁把它刪掉。**

### 2. 在本機執行

```bash
cd bl

export SUPABASE_ACCESS_TOKEN=貼上你的token

./tools/deploy.sh
```

腳本會自動：檢查 token → 執行 `ALL_in_one.sql` + `006_grant_minimal.sql` →
取得金鑰 → 設定 secrets → 部署 4 個函式 → 逐項驗證。

**選填變數**（不給也能跑，只是 AI 分頁會顯示未設定）：

```bash
export TURNSTILE_SECRET_KEY=...   # Cloudflare Turnstile secret
export AI_API_URL=https://api.openai.com/v1
export AI_API_KEY=sk-...
export AI_MODEL=gpt-4o-mini
```

---

## 方式 B · 手動（不跑腳本）

### B-1 · 執行 SQL

Dashboard → **SQL Editor** → New query → 貼上 → Run

1. <https://raw.githubusercontent.com/bbailan/bl/main/sql/ALL_in_one.sql>
   （= `004_bootstrap.sql` + `005_apps.sql` 串接）
2. <https://raw.githubusercontent.com/bbailan/bl/main/sql/006_grant_minimal.sql>
   （授權收斂，把多餘的 TRUNCATE / TRIGGER / REFERENCES 收回）

兩份都可以重複執行，不會出錯。

### B-2 · 部署 Edge Functions

Dashboard → **Edge Functions** → Deploy new function，逐一設定：

| 函式 | 需要的 secrets |
|---|---|
| `passkey` | `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`WEBAUTHN_RP_ID=bbailan.github.io`、`WEBAUTHN_RP_NAME=BAILAN ID`、`WEBAUTHN_ORIGINS=https://bbailan.github.io` |
| `passkey-login` | 同上 |
| `captcha-verify` | `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`CAPTCHA_PROVIDER=turnstile`、`TURNSTILE_SECRET_KEY` |
| `apps-api` | `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`AI_API_URL`、`AI_API_KEY`、`AI_MODEL=gpt-4o-mini` |

> `SUPABASE_URL` = `https://uvrtwknwoodgvywvztgv.supabase.co`
>
> **部署來源**：Dashboard 支援直接貼程式碼，或用 CLI（`supabase functions deploy <name>`）。
> 程式碼在本機 `supabase/functions/<name>/index.ts`。

---

## 驗證

```bash
KEY=sb_publishable_vCdG6cedocRh4qxHr01UfQ_wBX_CuAl
U=https://uvrtwknwoodgvywvztgv.supabase.co/functions/v1

# 每個函式要帶「子路徑」，根路徑回 404 是正常的
for p in "passkey/login/challenge" "passkey-login/login/challenge" \
         "captcha-verify/verify" "apps-api/quota"; do
  printf "%-34s %s\n" "$p" \
    "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$U/$p" \
      -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
      -H 'Content-Type: application/json' \
      -d '{"email":"probe@example.com","token":"dummy","action":"login"}')"
done
```

**預期結果**：`200`（正常業務邏輯）或 `401`（需要登入，代表函式活著）。

---

## 選配：AI 功能（需要外部 AI 金鑰）

`apps-api` 的 AI 對話功能需要一個 OpenAI 相容的 API 金鑰：

| 變數 | 範例 |
|---|---|
| `AI_API_URL` | `https://api.openai.com/v1` |
| `AI_API_KEY` | `sk-...` |
| `AI_MODEL` | `gpt-4o-mini` |

沒有這組金鑰，其他功能（CLOUD 存檔、KNOW 筆記、STORE 訂單）都照常運作，只有 AI 分頁會回報未設定。

---

## 已知陷阱（2026-12-04 踩過）

1. **supabase CLI 的函式部署必須在 `<workdir>/supabase/functions/<name>/index.ts` 結構下執行**，
   放在別的目錄會報 `entrypoint path does not exist`。
2. **CLI 需要 `--yes`**，否則非互動環境會停下來問確認。
3. **CLI 的退出碼不可靠**：「No change found」時仍可能回非 0，應以輸出內容判斷成功。
4. **CLI 的 `--project-ref` 已被標示 deprecated**（v4 會移除），目前仍可用。
5. **Management API 執行 SQL 回 201**（不是 200），判斷成功要兩者都算。
6. **函式根路徑回 404 是正常的** —— 一定要用子路徑測試。
7. **原始碼路由前綴要對**：`passkey-login` 曾誤寫成 `/passkey`，已修正。
8. **ALL_in_one.sql 的 GRANT 太寬**，會把 TRUNCATE / TRIGGER 給到前端角色，
   必須再跑 `006_grant_minimal.sql` 收斂。

---

## 已完成的事（不用重做）

- ✅ 官網 + Web App 已上線
- ✅ 舊 `/bl/hub/` 自動轉址到 `/bl/app/`
- ✅ 全部 10 張資料表建立完成，RLS 全部啟用，授權已收斂
- ✅ 4 個 Edge Function 全部 ACTIVE
- ✅ `captcha-verify` 實測回 200（Turnstile 測試 key）
- ✅ `passkey` 實測可簽發 WebAuthn challenge
- ✅ 全部頁面零 JS 錯誤、零水平溢出
