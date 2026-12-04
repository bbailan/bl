# =========================================================
# BAILAN 擺爛科技 · 專案說明
# =========================================================

## 這是什麼

BAILAN（擺爛科技）是「一個品牌，旗下多種數位產品，一個帳號通行所有服務」的科技集團品牌。

本倉庫同時包含三種東西：

| 路徑 | 內容 | 說明 |
|---|---|---|
| `/index.html` | 集團官網首頁 | 品牌門面、產品矩陣、三階段路線圖 |
| `/blueprint.html` | 品牌與技術發展藍圖 | 顧問交付文件：定位、SSO 架構、落地規劃、使用條款 |
| `/id/` | BAILAN ID 登入中心 | 真正可運作的會員系統（Email 密碼 + Passkey + 機器人驗證） |

## 檔案結構

```
bl/
├── index.html                    官網首頁
├── blueprint.html                品牌與技術藍圖（顧問文件）
├── manifest.webmanifest          PWA manifest（加入主畫面用）
├── README.md                     本說明
├── assets/
│   ├── style.css                 官網與藍圖共用樣式
│   ├── logo.png                  完整品牌 logo（透明底，去除白底）
│   ├── logo-wide.png             導覽列用橫式 logo 512 寬
│   ├── logo-512.png              完整 logo 方形 512
│   ├── icon-192.png              PWA 圖示 192（中央圖形）
│   ├── icon-512.png              PWA 圖示 512（中央圖形）
│   ├── icon-1024.png             高解析圖示 1024
│   └── apple-touch-icon.png      iOS 主畫面圖示 180
├── id/
│   ├── index.html                BAILAN ID 登入頁
│   ├── auth.css                  登入頁專用樣式
│   ├── auth.js                   認證核心邏輯（資料層 / CAPTCHA / Passkey）
│   └── config.js                 ★ 前端設定（貼 Supabase URL + publishable key）
├── sql/
│   ├── 001_schema.sql            建表 SQL（RLS + GRANT + POLICY）
│   ├── 002_functions_deploy.sql  Edge Function 部署指令
│   └── 003_passkey_challenges.sql Passkey challenge 表 + 驗證指令
└── supabase/
    └── functions/
        ├── captcha-verify/index.ts   Turnstile / reCAPTCHA 後端驗證
        └── passkey-login/index.ts    WebAuthn challenge 與簽章驗證
```

## ⚠️ 重要：資料現在在哪裡

**開箱即用的版本是「本機模式」。** 資料只存在瀏覽器的 localStorage，
清除瀏覽資料就會遺失，換裝置看不到。

要開通真正的雲端同步，必須完成下面兩件事：

### 步驟 1：建立 Supabase 專案

1. 到 <https://supabase.com> 登入（可用 GitHub 登入）
2. **New project** → 名稱自取 → Region 選 **Singapore** → 設定資料庫密碼
3. **Project Settings → API** → 複製 **Project URL**
4. 同頁複製 **Publishable key**（`sb_publishable_...`）

### 步驟 2：建立資料表

到 **SQL Editor → New query**，依序貼上執行：

1. `sql/001_schema.sql`
2. `sql/003_passkey_challenges.sql`

### 步驟 3：設定前端

打開 `id/config.js`，把值填進去：

```js
supabase: {
  url: 'https://xxxx.supabase.co',
  publishableKey: 'sb_publishable_xxx'
}
```

### 步驟 4：部署 Edge Function（機器人驗證 + Passkey）

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF

# secret 只放在後端，永遠不要寫進本倉庫
supabase secrets set TURNSTILE_SECRET_KEY=你的_TURNSTILE_SECRET
supabase secrets set CAPTCHA_ALLOWED_HOSTNAMES=USERNAME.github.io
supabase secrets set WEBAUTHN_RP_ID=USERNAME.github.io
supabase secrets set WEBAUTHN_ORIGINS=https://USERNAME.github.io
supabase secrets set WEBAUTHN_RP_NAME=BAILAN ID

supabase functions deploy captcha-verify
supabase functions deploy passkey-login
```

## 安全紅線

| 項目 | 位置 | 規則 |
|---|---|---|
| Supabase Project URL | `id/config.js` | ✅ 可公開 |
| Supabase publishable key | `id/config.js` | ✅ 可公開 |
| Turnstile sitekey | `id/config.js` | ✅ 可公開 |
| Supabase service_role key | Edge Functions 環境變數 | ❌ 絕不可公開 |
| Turnstile secret key | Edge Functions 環境變數 | ❌ 絕不可公開 |
| 資料庫密碼 | 不需要進前端 | ❌ 絕不可公開 |

**secret 一旦出現在這個倉庫，就等於已經外洩。** 提交前用 `grep -ri "secret\|service_role" .` 檢查一次。

## 部署

本倉庫是 **Project Site**（專案站）：

```
https://USERNAME.github.io/bl/
```

資源全部使用相對路徑（`./assets/style.css`、`./id/`），所以在 `/bl/` 或根網址下都能正常運作。

啟用 Pages：

**該倉庫 → Settings → Pages → Build and deployment → Source 選 `Deploy from a branch` → Branch 選 `main` → Folder 選 `/ (root)` → Save**

## 手機全螢幕測試

1. iOS Safari 打開網址
2. 分享 → **加入主畫面**
3. 從主畫面圖示開啟 → 應為 standalone（無網址列、無底部工具列）
4. 旋轉手機 → 應重新計算滿版，無白邊

> 補充：`apple-mobile-web-app-capable` 只在「加入主畫面」後生效。
> 直接在 Safari 分頁開啟時，瀏覽器 UI 無法用 HTML 強制隱藏。
> 這是 iOS 的限制，不是 bug。

## 授權與授權條款

本專案的技術示範碼（CAPTCHA / WebAuthn / RLS）取自公開規範實作，
可用於個人與商業專案。正式營運前請務必：

- 請法律專業人員審閱 `blueprint.html` 第 5 節的條款草案
- 確認 Cloudflare Turnstile / Google reCAPTCHA 的服務條款與資料處理規範
- 補上個資法/个資隱私權法要求的告知同意頁與資料刪除流程

---

© 2026 BAILAN TECHNOLOGY GROUP
