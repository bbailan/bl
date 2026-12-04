# BAILAN · 後端部署指引（Supabase）

> 狀態：**官網與 Web App 已上線**（<https://bbailan.github.io/bl/app/>）
> 會員系統（004）資料表**已建好**；剩下 005 產品線資料表 + 4 個 Edge Function。
>
> ⚠️ 這兩步需要你的 Supabase 管理權限，我無法代勞（沒有 access token）。
> 照下面「方式 A」做，大約 5 分鐘。

---

## 現況盤點（已自動檢查過）

| 項目 | 狀態 | 說明 |
|---|---|---|
| GitHub Pages（官網 + Web App） | ✅ 已上線 | `https://bbailan.github.io/bl/` · `https://bbailan.github.io/bl/app/` |
| `profiles` / `passkeys` / `login_events` / `passkey_challenges` | ✅ 已建 | 004 執行過 |
| `cloud_files` / `know_notes` / `store_products` / `store_orders` / `ai_conversations` / `ai_messages` | ❌ 未建 | **需執行 005** |
| `passkey` / `passkey-login` / `captcha-verify` / `apps-api` | ❌ 全部未部署 | **需部署 4 個** |

**所以：CLOUD / KNOW / STORE / AI 現在還沒有後端。** 會員登入（Email 密碼）可用，
但 Passkey、CLOUD 存檔、AI 對話都會失敗。

---

## 方式 A · 一鍵腳本（最快，5 分鐘）

### 1. 產生 Supabase Access Token

開啟 <https://supabase.com/dashboard/account/tokens> → 點 **Generate new token** → 複製。

### 2. 在本機執行

```bash
cd bl

export SUPABASE_ACCESS_TOKEN=貼上你的token
export SUPABASE_SERVICE_ROLE_KEY=貼上service_role金鑰   # ← 選填，見下
export SUPABASE_ANON_KEY=貼上anon金鑰                     # ← 選填

./tools/deploy.sh
```

> **service_role / anon 金鑰在哪？**
> Dashboard → 你的專案 → 齒輪 icon（Project Settings）→ **API**
> - `service_role` → 標示 **service_role** 那列的 `sb_secret_...`（舊版是 JWT）
> - `anon` → 標示 **anon** 或 `publishable` 那列
>
> 這兩個是**後端專用**，千萬不要貼到公開的 `id/config.js` 或推到 GitHub。

腳本會自動：連結專案 → 執行 004 & 005 → 部署 4 個函式 → 寫入 secrets → 驗證。

---

## 方式 B · 手動（不跑腳本）

### B-1 · 執行 SQL（一次搞定）

Dashboard → **SQL Editor** → New query → 貼上 → Run

**合併版（推薦，一次貼上）：**
<https://raw.githubusercontent.com/bbailan/bl/main/sql/ALL_in_one.sql>
（= `004_bootstrap.sql` + `005_apps.sql` 串接，可重複執行）

或分開依序執行：

1. <https://raw.githubusercontent.com/bbailan/bl/main/sql/004_bootstrap.sql>（已執行過，可重跑）
2. <https://raw.githubusercontent.com/bbailan/bl/main/sql/005_apps.sql>

兩份都可以重複執行（`if not exists`），不會出錯。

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
for fn in passkey passkey-login captcha-verify apps-api; do
  printf "%-16s %s\n" "$fn" \
    "$(curl -s -o /dev/null -w '%{http_code}' -X POST \
      https://uvrtwknwoodgvywvztgv.supabase.co/functions/v1/$fn \
      -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d '{}')"
done
```

**全部不是 404 就是成功。**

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

## 已完成的事（不用重做）

- ✅ 官網 + Web App 已上線
- ✅ 舊 `/bl/hub/` 自動轉址到 `/bl/app/`
- ✅ 004 會員系統資料表已建好
- ✅ `passkey` 函式已部署
- ✅ 全部頁面零 JS 錯誤、零水平溢出
