# =========================================================
# BAILAN 擺爛科技 · 專案說明
# =========================================================

## 這是什麼

BAILAN（擺爛科技）是「一個品牌，旗下多種數位產品，一個帳號通行所有服務」的科技集團品牌。

本倉庫同時包含三種東西：

| 路徑 | 內容 | 說明 |
|---|---|---|
| `/index.html` | 集團官網首頁 | 品牌門面、產品矩陣、三階段路線圖 |
| `/app/` | **產品群 Web App** | 可加入主畫面的 App 殼：應用圖示網格、分類、搜尋、登入狀態 |
| `/blueprint.html` | 品牌與技術發展藍圖 | 顧問交付文件：定位、SSO 架構、落地規劃、使用條款 |
| `/id/` | BAILAN ID 登入中心 | 真正可運作的會員系統（Email 密碼 + Passkey + 機器人驗證） |

### 兩個網址

線上部署後（假設 GitHub Pages 網址為 `https://bbailan.github.io/bl/`）：

| 用途 | 網址 | 加入主畫面後 |
|---|---|---|
| **官網**（說明品牌） | `https://bbailan.github.io/bl/` | 一般網頁 |
| **Web App**（日常使用） | `https://bbailan.github.io/bl/app/` | 獨立 App 圖示，全屏無網址列 |

兩個都可以各自「加入主畫面」。Web App 裡的「管理 → 官方網站」可隨時跳回官網。
舊的 `/bl/hub/` 會自動轉址到 `/bl/app/`，舊連結不會壞。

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
├── app/                           ★★ 產品群 Web App（可加入主畫面的 App 殼）
│   ├── index.html                App 主頁（4 個分頁：應用 / 工具 / 帳號 / 管理）
│   ├── app.css                   App 專用樣式（深色玻璃 + 大圓角圖示網格）
│   ├── app.js                    App 邏輯（分頁路由 / registry / 搜尋 / 登入）
│   ├── apps.registry.json        ★★ 產品清單（新增產品只改這一個檔）
│   ├── apps.registry.schema.json registry 的 JSON Schema（編輯器自動補完）
│   └── manifest.webmanifest      App 的 PWA manifest
├── hub/                           舊入口（已遷移，保留為自動轉址頁）
│   ├── index.html                → 自動轉址到 /app/
│   └── ...                       舊版樣式與邏輯（保留備查）
├── apps/                          各產品線子站（由 registry 自動產生）
│   ├── _template.html            子站範本
│   ├── app.css / app.js          子站共用樣式與邏輯
│   ├── data.js                   子站共用資料層（BAILAN_API：rest / fn / onAuth）
│   ├── cloud/                    ★ BAILAN CLOUD 完整工作區（手寫，含 cloud.js / cloud.css）
│   └── know/  tools/  store/  ai/   自動產生的子站
├── tools/
│   └── build-apps.js              從 registry 產生子站（npm run build）
├── package.json                   npm run build
├── id/
│   ├── index.html                BAILAN ID 登入頁
│   ├── auth.css                  登入頁專用樣式
│   ├── auth.js                   認證核心邏輯（資料層 / CAPTCHA / Passkey）
│   └── config.js                 ★ 前端設定（貼 Supabase URL + publishable key）
├── sql/
│   ├── 004_bootstrap.sql         ★ 一鍵初始化（001+003 合併，可重複執行，必須先跑）
│   ├── 005_apps.sql              ★ 第二階段資料表 + GRANT（CLOUD/KNOW/STORE/AI，必須後跑）
│   ├── 001_schema.sql            建表 SQL（RLS + GRANT + POLICY）
│   ├── 002_functions_deploy.sql  Edge Function 部署指令
│   └── 003_passkey_challenges.sql Passkey challenge 表 + 驗證指令
└── supabase/
    └── functions/
        ├── captcha-verify/index.ts   Turnstile / reCAPTCHA 後端驗證
        ├── passkey-login/index.ts    WebAuthn challenge 與簽章驗證
        └── passkey/index.ts          ★ 實際部署的 passkey 函式（slug = passkey）
```

## ★ 新增一個產品（可擴充機制）

整套架構的核心：**新增一個產品只需要動一個檔案。**

### 步驟 1 · 在 `app/apps.registry.json` 加一筆

```json
{
  "key": "newapp",
  "name": "BAILAN 新產品",
  "icon": "✨",
  "url": "../apps/newapp/",
  "tagline": "一句話定位",
  "desc": "說明文字",
  "category": "utility",
  "status": "live",
  "statusLabel": "已啟用",
  "features": ["功能一", "功能二", "功能三"],
  "requiresLogin": true,
  "accent": "#4c7dff"
}
```

### 步驟 2 · 產生子站

```bash
npm run build
```

`tools/build-apps.js` 會自動：

- 用 `apps/_template.html` 產生 `apps/newapp/index.html`
- 替換掉名稱、圖示、說明、CTA 等所有佔位符
- 清理 registry 中已移除的舊目錄

### 步驟 3 · 提交

```bash
git add -A && git commit -m "feat: 新增 BAILAN 新產品" && git push
```

**Hub 頁面、導覽列、會員頁的服務卡片、分類篩選、搜尋**全部會自動跟著更新，
不需要改任何 HTML 或 CSS。

### 檔案對照

| 想做的事 | 改哪裡 |
|---|---|
| 新增產品 | `app/apps.registry.json` 加一筆 → `npm run build` |
| 調整某產品的文案 | `app/apps.registry.json` 對應那一筆 |
| 換整體視覺風格 | `app/app.css` |
| 調整子站外觀 | `apps/app.css` |
| 調整子站內容（功能卡說明、規格表） | `apps/app.js` 的 `SPECS` / `FEATURE_DESC` |
| 加一頁新頁面（不是產品線） | 直接在 `apps/` 下建資料夾，於 `app/apps.registry.json` 用 `url` 指過去 |

### 命名規則

| 欄位 | 規則 |
|---|---|
| `key` | 小寫字母 + 數字 + 連字號，同時是 `apps/<key>/` 的目錄名 |
| `url` | 必須相對於 `app/`，所以以 `../` 開頭 |
| `category` | `core` / `storage` / `knowledge` / `utility` / `commerce` / `ai` / `personal` |
| `status` | `live`（已啟用）/ `beta`（測試中）/ `planned`（規劃中） |

## 新增一個 App

**只有一個資料來源：`app/apps.registry.json`。** 加一筆紀錄，Web App 就多一張圖示——
不用改任何 HTML、任何 CSS、任何 JS。

```json
{
  "key": "notes",
  "name": "BAILAN NOTES",
  "icon": "doc",
  "url": "../apps/notes/",
  "tagline": { "zh": "筆記 · 速記", "en": "Notes · Quick capture" },
  "desc": {
    "zh": "說明文字",
    "en": "Description text"
  },
  "category": "knowledge",
  "status": "live",
  "statusLabel": { "zh": "已啟用", "en": "Live" },
  "features": [
    { "zh": "功能一", "en": "Feature one" }
  ],
  "requiresLogin": true,
  "accent": "#a78bfa"
}
```

| 欄位 | 必要 | 說明 |
|---|---|---|
| `key` | ✅ | 唯一識別碼，小寫字母/數字/連字號 |
| `name` | ✅ | 顯示名稱（不隨語言切換） |
| `icon` | ✅ | `assets/icons.js` 裡的 key（`id`/`cloud`/`know`/`tools`/`store`/`ai`/`doc`/`link`/`phone`…），找不到就用 emoji |
| `url` | ✅ | 相對於 `app/`，所以以 `../` 開頭 |
| `tagline` / `desc` | 建議 | `{ zh, en }` 雙語物件 |
| `category` | 建議 | 對應 `categoryLabels` 的 key；新分類要一併加到 `categoryLabels` |
| `status` | ✅ | `live` / `beta` / `planned` |
| `requiresLogin` | ✅ | `true` 則未登入時圖示會變淡並加上鎖頭 |
| `accent` | 建議 | 主題色（hex），決定圖示底色與光暈 |

改完存檔、推上 GitHub，Web App 重新整理就會出現新圖示。
（若該 App 有自己的頁面，另外在 `apps/<key>/` 放一個 `index.html`，
或跑 `npm run build` 讓 `tools/build-apps.js` 從 registry 產生子站。）

## ⚠️ 重要：資料現在在哪裡

**目前狀態：Supabase 已接線（`id/config.js` 已填 Project URL 與 publishable key），
但資料表與 Edge Function 尚未建立。**

| 功能 | 現在能不能用 | 缺什麼 |
|---|---|---|
| 官網、藍圖文件 | ✅ 可看 | — |
| 登入頁 UI、Turnstile 元件 | ✅ 可看可用 | — |
| Email 密碼註冊/登入 | ⚠️ 會打 Supabase，但表還沒建 | 執行 `sql/004_bootstrap.sql` |
| 機器人驗證「後端」驗證 | ✅ 已部署，缺 secret 時明確報錯 | 設定 `TURNSTILE_SECRET_KEY` |
| Passkey 登入 | ✅ 已部署並通過端到端測試 | 已完成 |
| BAILAN CLOUD 檔案工作區 | ✅ 前端完整（登入後自動切換） | 需 `cloud_files` 表 + `apps-api` Edge Function |

未接資料表時，App 會自動降級並在畫面上明確標示，不會假裝成功。

要開通完整功能，依序完成下面四步：

### 步驟 1：建立 Supabase 專案

1. 到 <https://supabase.com> 登入（可用 GitHub 登入）
2. **New project** → 名稱自取 → Region 選 **Singapore** → 設定資料庫密碼
3. **Project Settings → API** → 複製 **Project URL**
4. 同頁複製 **Publishable key**（`sb_publishable_...`）

### 步驟 2：建立資料表

到 **SQL Editor → New query**，**依序貼上並執行兩份**：

| 順序 | 檔案 | 內容 |
|---|---|---|
| ① | `sql/004_bootstrap.sql` | `profiles` / `passkeys` / `login_events` / `passkey_challenges` |
| ② | `sql/005_apps.sql` | `cloud_files` / `know_notes` / `store_products` / `store_orders` / `ai_conversations` / `ai_messages` |

> 兩份都可重複執行（idempotent）。`005` 依賴 `004` 建立的 `profiles`，所以順序不能顛倒。
> 005 內含 **GRANT 授權**——少了這段，前端會拿到 `permission denied for table ...`，第二階段功能全部失效。

直接用連結複製內容：
- <https://raw.githubusercontent.com/bbailan/bl/main/sql/004_bootstrap.sql>
- <https://raw.githubusercontent.com/bbailan/bl/main/sql/005_apps.sql>

執行後最下方會列出各表的 `rowsecurity`，除了 `store_products`（公開商品目錄）之外應全為 `t`：
`profiles` / `passkeys` / `login_events` / `passkey_challenges` / `cloud_files` / `know_notes` / `store_orders` / `ai_conversations` / `ai_messages`

### 步驟 3：設定前端

`id/config.js` **已填好**：

```js
supabase: {
  url: 'https://uvrtwknwoodgvywvztgv.supabase.co',
  publishableKey: 'sb_publishable_vCdG6cedocRh4qxHr01UfQ_wBX_CuAl'
}
```

（這兩個值設計上就是公開的；`service_role` / secret 永遠不放這裡）

### 步驟 4：部署 Edge Function（機器人驗證 + Passkey）

> **目前狀態：已部署完成。** 專案 `uvrtwknwoodgvywvztgv` 上 `captcha`（v3）與 `passkey`（v7）皆為 `ACTIVE`。

函式名稱刻意對齊前端呼叫路徑（`captcha/verify`、`passkey/login/challenge` 等），因此 slug 是 `captcha` 與 `passkey`，**不是** `captcha-verify` / `passkey-login`。

```bash
supabase login
supabase link --project-ref uvrtwknwoodgvywvztgv

# secret 只放在後端，永遠不要寫進本倉庫
supabase secrets set TURNSTILE_SECRET_KEY=你的_TURNSTILE_SECRET
supabase secrets set CAPTCHA_ALLOWED_HOSTNAMES=bbailan.github.io
supabase secrets set WEBAUTHN_RP_ID=bbailan.github.io
supabase secrets set WEBAUTHN_ORIGINS=https://bbailan.github.io
supabase secrets set WEBAUTHN_RP_NAME="BAILAN ID"

supabase functions deploy captcha --no-verify-jwt
supabase functions deploy passkey --no-verify-jwt
```

`verify_jwt` 必須關閉，因為未登入使用者也要能呼叫 `captcha/verify` 與 `passkey/login/*`。

#### 函式路由一覽

| 函式 | 路由 | 說明 |
|---|---|---|
| `captcha` | `POST /captcha/verify` | 驗證 Turnstile / reCAPTCHA token |
| `passkey` | `POST /passkey/register/challenge` | 需登入，回傳註冊 challenge |
| `passkey` | `POST /passkey/register/verify` | 驗證 attestation 並儲存公鑰 |
| `passkey` | `POST /passkey/login/challenge` | 回傳登入 challenge + allowCredentials |
| `passkey` | `POST /passkey/login/verify` | 驗簽，成功回傳 `token_hash` |

前端拿到 `token_hash` 後用 `supabase.auth.verifyOtp({ type: 'magiclink', token_hash })` 換 session。

#### 還缺的一步

目前用的是 Cloudflare 官方**測試 secret**（`1x0000000000000000000000000000000AA`），對應 `id/config.js` 裡的測試 sitekey。這組 key 對任何 token 都回 `success: true`，**只能驗證串接是否正常，不能阻擋機器人**。

正式上線要換成自己的：

1. <https://dash.cloudflare.com> → **Turnstile** → **Add site**
2. Domain 填 `bbailan.github.io`
3. Widget Mode 選 **Managed**
4. 複製 **Site Key**（`0x4AAAAAAA...`）→ 貼到 `id/config.js` 的 `captcha.turnstileSiteKey`
5. 複製 **Secret Key** → 設定到 Supabase：

```bash
supabase secrets set TURNSTILE_SECRET_KEY=0x4AAAAAAA...
supabase secrets set CAPTCHA_ALLOWED_HOSTNAMES=bbailan.github.io
```

> `CAPTCHA_ALLOWED_HOSTNAMES` 是可選的第二道防線。設定後會比對 Turnstile 回傳的 `hostname`，防止有人拿你的 sitekey 在其他網域使用。**注意：測試 key 的 hostname 固定是 `example.com`，所以使用測試 key 時不要設這個白名單，否則會全部被擋。**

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
