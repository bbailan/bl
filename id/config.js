/* =========================================================
   BAILAN ID · 前端設定檔
   檔案：id/config.js
   ---------------------------------------------------------
   ⚠️ 這個檔案是「公開的」，會被推到 GitHub Pages。
      裡面只能放「設計上就該公開」的東西：
        - Supabase Project URL
        - Supabase publishable key（sb_publishable_...）
        - Turnstile / reCAPTCHA 的 sitekey
   絕對不可以放進來的東西：
        - Supabase service_role key
        - Turnstile / reCAPTCHA 的 secret key
        - 資料庫密碼
        - 任何 JWT secret
   secret 只能放在後端（Supabase Edge Function 的環境變數）。
   ========================================================= */

window.BAILAN_CONFIG = {
  /* ---------- Supabase ---------- */
  supabase: {
    // 留空字串 = 自動降級為「純本機模式」
    // 目前指向使用者自有的 Supabase 專案（Singapore）
    url: 'https://uvrtwknwoodgvywvztgv.supabase.co',
    publishableKey: 'sb_publishable_vCdG6cedocRh4qxHr01UfQ_wBX_CuAl'
  },

  /* ---------- 機器人驗證 ---------- */
  captcha: {
    // 'turnstile' | 'recaptcha' | 'none'
    // 'none' 時表單按鈕不會因機器人驗證而鎖定（僅供本機開發）
    provider: 'turnstile',

    // Cloudflare Turnstile sitekey
    // 測試 key（官方提供，永远回傳成功，僅供測試）
    turnstileSiteKey: '1x00000000000000000000AA',

    // Google reCAPTCHA v2 sitekey
    // 測試 key
    recaptchaSiteKey: '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI'
  },

  /* ---------- 功能開關 ---------- */
  features: {
    passkey: true,     // 啟用 Passkey（WebAuthn）註冊與登入
    offlineCache: true // 離線可讀 + 恢復連線自動同步
  },

  /* ---------- 產品群入口 ---------- */
  hub: {
    // 所有產品線的清單來源（新增產品只改這個檔）
    registryUrl: '../app/apps.registry.json',
    entryUrl: '../app/'
  },

  /* ---------- 會員設定 ---------- */
  member: {
    memberNoPrefix: 'BL-',
    memberNoDigits: 6,
    defaultTier: 'free',
    // 六條產品線的開通狀態
    services: [
      { key: 'id',      name: 'BAILAN ID',    icon: '🧬', desc: '統一會員 · 登入 · 身份', enabled: true  },
      { key: 'cloud',   name: 'BAILAN CLOUD', icon: '☁️', desc: '雲端儲存 · 檔案管理', enabled: false },
      { key: 'know',    name: 'BAILAN KNOW',  icon: '📚', desc: '知識 · 資料 · 百科',   enabled: false },
      { key: 'tools',   name: 'BAILAN TOOLS', icon: '🧰', desc: '線上工具 · 數位服務', enabled: true  },
      { key: 'store',   name: 'BAILAN STORE', icon: '🛍️', desc: '虛擬商品 · 數位商城', enabled: false },
      { key: 'ai',      name: 'BAILAN AI',    icon: '🤖', desc: 'AI 應用 · 智慧助手',   enabled: false }
    ]
  }
};
