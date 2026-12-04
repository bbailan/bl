/* =========================================================
   BAILAN · 共用多語系模組（i18n.js）
   ---------------------------------------------------------
   用法：
     1. 在 <head> 引入 <script src="/bl/assets/i18n.js"></script>
        （子站用 "../../assets/i18n.js"）
     2. 標記需要翻譯的元素：
        <h1 data-i18n="home.title"></h1>
        <p data-i18n="home.desc"></p>
        <span data-i18n="nav.login"></span>
        <button data-i18n-attr="aria-label:common.back"></button>
        <input data-i18n-attr="placeholder:search.placeholder">
        <p data-i18n-html="home.note"></p>   ← 允許 <b> 等標籤
     3. 需要切換按鈕時，插入 <div data-lang-switch></div>

   設計原則：
     - 語言存 localStorage（key: bailan.lang），跨站共用
     - 預設跟隨瀏覽器語言（en-* → English，其餘 → 中文）
     - 切換時更新 <html lang> 與所有 data-i18n 元素，不重整頁面
   ========================================================= */

(function (global) {
  'use strict';

  var STORAGE_KEY = 'bailan.lang';
  var LANGS = ['zh', 'en'];

  /* ---------- 字典 ----------
     命名規則：區塊.鍵
     zh = 繁體中文（台灣用語），en = English
  ---------------------------------------------------------------- */
  var DICT = {
    /* ===== 共用 ===== */
    common: {
      login:        { zh: '登入', en: 'Sign in' },
      logout:       { zh: '登出', en: 'Sign out' },
      register:     { zh: '註冊', en: 'Sign up' },
      back:         { zh: '返回', en: 'Back' },
      hub:          { zh: 'Hub', en: 'Hub' },
      allProducts:  { zh: '看全部產品', en: 'All products' },
      startUsing:   { zh: '開始使用', en: 'Get started' },
      loading:      { zh: '載入中…', en: 'Loading…' },
      copy:         { zh: '複製', en: 'Copy' },
      copied:       { zh: '已複製', en: 'Copied' },
      clear:        { zh: '清除', en: 'Clear' },
      delete:       { zh: '刪除', en: 'Delete' },
      reset:        { zh: '重設', en: 'Reset' },
      download:     { zh: '下載', en: 'Download' },
      upload:       { zh: '上傳', en: 'Upload' },
      process:      { zh: '處理', en: 'Process' },
      optional:     { zh: '選填', en: 'Optional' },
      language:     { zh: '語言', en: 'Language' },
      zh:           { zh: '中文', en: '中文' },
      en:           { zh: 'English', en: 'English' },
      comingSoon:   { zh: '敬請期待', en: 'Coming soon' },
      loginNeeded:  { zh: '這個功能需要先登入 BAILAN ID。', en: 'Please sign in to BAILAN ID to use this feature.' },
      loggedIn:     { zh: '已登入，權限已解鎖。', en: 'Signed in — access unlocked.' },
      toolOffline:  { zh: '全部工具都在你的瀏覽器本機執行，檔案不會上傳到伺服器。',
                      en: 'All tools run locally in your browser — no files are uploaded.' }
    },

    /* ===== 官網 ===== */
    site: {
      heroTitle:   { zh: '一個帳號，通行所有服務。', en: 'One account. Every service.' },
      heroDesc:    { zh: 'BAILAN 產品群以 BAILAN ID 為身份核心，註冊一次，通行 Cloud、Know、Tools、Store、AI 全部服務。',
                      en: 'The BAILAN product family is powered by BAILAN ID. Sign up once to access Cloud, Know, Tools, Store and AI.' },
      openHub:     { zh: '開啟 Hub', en: 'Open Hub' },
      productLine: { zh: '六條產品線', en: 'Six product lines' },
      productDesc: { zh: '全部沿用同一個身份與權限', en: 'All sharing one identity and permission set' }
    },

    /* ===== Hub ===== */
    hub: {
      filterAll:    { zh: '全部', en: 'All' },
      live:         { zh: '已啟用', en: 'Live' },
      comingSoon:   { zh: '敬請期待', en: 'Soon' },
      open:         { zh: '開啟', en: 'Open' },
      active:       { zh: '已開通', en: 'Active' },
      loadFailed:   { zh: '產品清單載入失敗，請稍後再試', en: 'Failed to load the product list. Please try again later.' },
      searchPlaceholder: { zh: '搜尋產品…', en: 'Search products…' },
      title:       { zh: '產品群入口', en: 'Product Hub' },
      subtitle:    { zh: '所有 BAILAN 服務的單一入口，權限沿用同一個身份。',
                    en: 'The single entry to every BAILAN service, sharing one identity.' },
      enabled:     { zh: '已啟用', en: 'Active' },
      locked:      { zh: '尚未開放', en: 'Not available' },
      quickLinks:  { zh: '快速連結', en: 'Quick links' },
      myServices:  { zh: '我已開通的服務', en: 'My active services' },
      noneOpen:    { zh: '你還沒有開通任何服務。', en: 'You have not activated any service yet.' },
      personal:    { zh: '我的', en: 'Personal' }
    },


    /* ===== BAILAN ID ===== */
    id: {
      title:       { zh: 'BAILAN ID', en: 'BAILAN ID' },
      signIn:      { zh: '登入 BAILAN ID', en: 'Sign in to BAILAN ID' },
      signUp:      { zh: '註冊 BAILAN ID', en: 'Create your BAILAN ID' },
      subtitle:    { zh: '一個帳號就通行 CLOUD · KNOW · TOOLS · STORE · AI 全部服務。',
                    en: 'One account for CLOUD · KNOW · TOOLS · STORE · AI.' },
      email:       { zh: '電子郵件', en: 'Email' },
      password:    { zh: '密碼', en: 'Password' },
      name:        { zh: '名稱', en: 'Name' },
      show:        { zh: '顯示', en: 'Show' },
      hide:        { zh: '隱藏', en: 'Hide' },
      remember:    { zh: '記住這台裝置', en: 'Remember this device' },
      forgot:      { zh: '忘記密碼？', en: 'Forgot password?' },
      passkeyBtn:  { zh: '使用 Face ID / Passkey 登入', en: 'Sign in with Face ID / Passkey' },
      orUsePwd:    { zh: '或使用密碼', en: 'or use password' },
      captcha:     { zh: '機器人驗證', en: 'Bot check' },
      passkeyOk:   { zh: '驗證完成，可以送出。', en: 'Verification complete — you can submit.' },
      captchaWait: { zh: '等待驗證…', en: 'Waiting for verification…' },
      captchaFail: { zh: '驗證發生錯誤，請重試。', en: 'Verification failed. Please retry.' },
      captchaNone: { zh: '未設定機器人驗證服務（provider = none）。', en: 'No captcha provider configured (provider = none).' },
      captchaDev:  { zh: '開發模式：已略過機器人驗證。', en: 'Dev mode: captcha skipped.' },
      capExpired:  { zh: '驗證已過期，請重新完成。', en: 'The check expired — please redo it.' },
      capLoadFail: { zh: '無法載入機器人驗證元件，請檢查網路。', en: 'Could not load the bot-check widget — please check your connection.' },

      /* --- 會員視圖動態文案 --- */
      myPasskey:    { zh: '我的 Passkey', en: 'My Passkey' },
      signedInAs:   { zh: 'BAILAN ID · 已登入', en: 'BAILAN ID · Signed in' },
      userAvatar:   { zh: '使用者頭像', en: 'User avatar' },
      goTo:         { zh: '前往 {0}', en: 'Go to {0}' },
      svcLive:      { zh: '已啟用', en: 'Live' },
      svcSoon:      { zh: '尚未開放', en: 'Not open yet' },
      pkCount:      { zh: '已註冊 {0} 組 Passkey', en: '{0} passkey(s) registered' },
      pkCreatedAt:  { zh: '建立於 {0}', en: 'Created {0}' },
      pkSynced:     { zh: '已同步雲端', en: 'Synced to cloud' },
      pkLocalOnly:  { zh: '僅本機', en: 'Local only' },
      syncCloud:    { zh: '已連線 Supabase 雲端', en: 'Connected to Supabase cloud' },
      lastSync:     { zh: '最後同步 {0}', en: 'Last sync {0}' },
      waitingSync:  { zh: '等待同步', en: 'Waiting to sync' },
      syncLocalWarn:{ zh: '⚠️ 本機模式：資料只存在此瀏覽器，清除瀏覽資料會遺失',
                        en: '⚠️ Local mode: data lives only in this browser and will be lost if you clear site data.' },
      passkeyTitle:{ zh: '通行方式（Passkey）', en: 'Passkey' },
      passkeyDesc: { zh: '用 Face ID、Touch ID 或指紋登入，不必再記密碼。生物辨識由你的裝置在本機完成，驗證影像不會傳送到我們的伺服器。',
                    en: 'Sign in with Face ID, Touch ID or a fingerprint — no password to remember. Biometrics are verified on your device; nothing is sent to our servers.' },
      addPasskey:  { zh: '新增 Passkey', en: 'Add Passkey' },
      noPasskey:   { zh: '尚未新增任何 Passkey。', en: 'No passkey yet.' },
      memberNo:    { zh: '會員編號', en: 'Member ID' },
      tier:        { zh: '等級', en: 'Tier' },
      services:    { zh: '已開通的服務', en: 'Activated services' },
      synced:      { zh: '已連線 Supabase 雲端', en: 'Synced with Supabase cloud' },
      openHub:     { zh: '開啟產品群入口 Hub →', en: 'Open Product Hub →' },
      regSuccess:  { zh: '註冊成功，歡迎加入 BAILAN！', en: 'Account created — welcome to BAILAN!' },
      loginSuccess:{ zh: '歡迎回來', en: 'Welcome back' },
      passkeyOk2:  { zh: 'Passkey 驗證成功，登入中…', en: 'Passkey verified — signing you in…' },

      /* --- ID 頁面補充 --- */
      brand:       { zh: '擺爛科技 · 統一會員', en: 'BAILAN TECH · Unified membership' },
      tabLogin:    { zh: '登入', en: 'Sign in' },
      tabRegister: { zh: '註冊', en: 'Sign up' },
      loginHead:   { zh: '登入 BAILAN ID', en: 'Sign in to BAILAN ID' },
      regHead:     { zh: '建立 BAILAN ID', en: 'Create your BAILAN ID' },
      forgotHead:  { zh: '重設密碼', en: 'Reset your password' },
      regSub:      { zh: '註冊一次，通行整個 BAILAN 生態系。這是集團第一個核心產品。',
                    en: 'Register once and unlock the whole BAILAN ecosystem — the group\'s first core product.' },
      forgotSub:   { zh: '輸入註冊時使用的電子郵件，我們會寄出重設連結。',
                    en: 'Enter the email you registered with and we\'ll send a reset link.' },
      pkSupported: { zh: '此瀏覽器支援 Passkey', en: 'Passkey supported in this browser' },
      minChars:    { zh: '至少 8 個字元', en: 'At least 8 characters' },
      nickname:    { zh: '暱稱', en: 'Nickname' },
      nicknamePh:  { zh: '想被怎麼叫？', en: 'What should we call you?' },
      createBtn:   { zh: '建立帳號', en: 'Create account' },
      terms:       { zh: '建立即表示同意 使用條款 與 隱私政策。密碼請妥善保管——我們不會向你索取密碼。',
                    en: 'By creating an account you agree to the Terms of Service and Privacy Policy. Keep your password safe — we will never ask for it.' },
      sendReset:   { zh: '寄出重設信', en: 'Send reset link' },
      backLogin:   { zh: '返回登入', en: 'Back to sign in' },
      syncNote:    { zh: '你的身份已同步到 BAILAN ID。各項服務的權限由各產品獨立控管。',
                    en: 'Your identity is synced to BAILAN ID. Each product manages its own access rules.' },
      servicesSub: { zh: '「註冊一次，通行全系列服務」——目前已啟用的產品線。點擊卡片可直接前往該產品。',
                    en: 'Register once, use every service — the products currently live. Tap a card to go straight there.' },
      localCache:  { zh: '本機快取', en: 'Local cache' },
      noPasskeyReg:{ zh: '尚未註冊 Passkey', en: 'No passkey registered' },
      addPasskey:  { zh: '註冊新的 Passkey', en: 'Register a new Passkey' },
      security:    { zh: '帳號安全', en: 'Account security' },
      securitySub: { zh: '更改顯示名稱與大頭貼。', en: 'Update your display name and avatar.' },
      avatarUrl:   { zh: '頭像圖片網址', en: 'Avatar image URL' },
      saveChanges: { zh: '儲存變更', en: 'Save changes' },
      backHome:    { zh: '← 回官網', en: '← Back to site' },
      logout:      { zh: '登出', en: 'Sign out' },
      clearCache:  { zh: '清除本機資料', en: 'Clear local data' },
      refresh:     { zh: '重新整理', en: 'Refresh' },
      user:        { zh: '使用者', en: 'User' },
      pwToggleAria:{ zh: '顯示或隱藏密碼', en: 'Show or hide password' },
      pwPlaceholder:{ zh: '至少 8 個字元', en: 'At least 8 characters' },
      emailPlaceholder: { zh: 'you@example.com', en: 'you@example.com' },
      homeAria:    { zh: '回到 BAILAN 首頁', en: 'Back to BAILAN home' },
      tabAria:     { zh: '登入或註冊', en: 'Sign in or sign up' },

      /* --- 動態訊息 --- */
      msgNeedFields:  { zh: '請填寫電子郵件與密碼', en: 'Please enter your email and password' },
      msgPwdShort:    { zh: '密碼至少需要 8 個字元', en: 'Password must be at least 8 characters' },
      msgNeedCaptcha: { zh: '請先完成機器人驗證', en: 'Please complete the bot check first' },
      msgCaptchaLocal:{ zh: '⚠️ 機器人驗證後端尚未部署：本次僅完成前端驗證，無法真正阻擋自動化註冊。',
                        en: '⚠️ The bot-check backend is not deployed: only the front-end check ran, so automated sign-ups are not actually blocked.' },
      msgLocalReg:    { zh: '⚠️ 本機模式：帳號只存在於此瀏覽器，未寫入雲端。清除瀏覽資料會遺失。',
                        en: '⚠️ Local mode: the account exists only in this browser and was not written to the cloud. Clearing site data will lose it.' },
      toastLocalReg:  { zh: '已在本機建立帳號（未同步雲端）', en: 'Account created locally (not synced to the cloud)' },
      toastRegOk:     { zh: '註冊成功', en: 'Signed up' },
      msgRegEmail:    { zh: '註冊成功！我們已寄出驗證信，請先完成 Email 驗證再登入。',
                        en: 'Account created! We sent a verification email — please verify it before signing in.' },
      toastCheckMail: { zh: '請查收驗證信', en: 'Check your inbox' },
      msgNoBackend:   { zh: '後端服務無法連線。若你剛建立 Supabase 專案，請先執行 sql/001_schema.sql 並部署 Edge Functions。',
                        en: 'Cannot reach the backend. If you just created a Supabase project, run sql/001_schema.sql and deploy the Edge Functions first.' },
      toastLocalLogin:{ zh: '本機登入成功', en: 'Signed in from local cache' },
      msgLocalLogin:  { zh: '已從本機快取登入。', en: 'Signed in from the local cache.' },
      msgLoginOk:     { zh: '登入成功。', en: 'Signed in.' },
      msgNoPasskeyBr: { zh: '此瀏覽器不支援 Passkey。請改用密碼登入，或改用 iOS 16+ / Android 9+ 的瀏覽器。',
                        en: 'This browser does not support Passkey. Sign in with a password instead, or use an iOS 16+ / Android 9+ browser.' },
      msgPkLocal:     { zh: '⚠️ 目前為本機模式：Passkey 介面已觸發，但簽章未經後端驗證，無法完成安全登入。',
                        en: '⚠️ Local mode: the Passkey prompt ran, but the assertion was not verified by the backend, so this cannot complete a secure sign-in.' },
      toastLocalDemo: { zh: '本機示範模式', en: 'Local demo mode' },
      msgPkVerify:    { zh: 'Passkey 驗證成功，登入中…', en: 'Passkey verified — signing you in…' },
      toastPkVerify:  { zh: 'Passkey 驗證成功', en: 'Passkey verified' },
      msgPkPartial:   { zh: 'Passkey 驗證成功，但登入階段未完成，請改用密碼登入。',
                        en: 'Passkey verified, but the sign-in step did not complete. Please sign in with a password.' },
      toastNeedLogin: { zh: '請先登入', en: 'Please sign in first' },
      toastNoPkSupport:{ zh: '此瀏覽器不支援 Passkey', en: 'This browser does not support Passkey' },
      toastPkAdded:   { zh: 'Passkey 已註冊（僅本機）', en: 'Passkey registered (local only)' },
      toastPkAddedCloud:{ zh: 'Passkey 已註冊並同步雲端', en: 'Passkey registered and synced to the cloud' },
      msgNeedEmail:   { zh: '請填寫電子郵件', en: 'Please enter your email' },
      msgLocalReset:  { zh: '⚠️ 本機模式：無法寄出重設信。', en: '⚠️ Local mode: reset emails cannot be sent.' },
      msgResetSent:   { zh: '重設信已寄出，請查收信箱。', en: 'Reset link sent — please check your inbox.' },
      toastResetSent: { zh: '已寄出重設信', en: 'Reset link sent' },
      toastLoggedOut: { zh: '已登出', en: 'Signed out' },
      toastCleared:   { zh: '已清除本機資料', en: 'Local data cleared' },
      toastUpdated:   { zh: '已更新', en: 'Updated' },
      toastSyncing:   { zh: '已恢復連線，正在同步…', en: 'Back online — syncing…' },
      toastSyncDone:  { zh: '同步完成', en: 'Sync complete' },
      toastOffline:   { zh: '已離線，仍可讀取本機快取', en: 'You are offline — still showing the local cache' },
      toastPkRemoved: { zh: '已移除本機 Passkey 紀錄', en: 'Local passkey record removed' },

      /* --- friendlyError 對應 --- */
      errBadCreds:    { zh: 'Email 或密碼錯誤。', en: 'Wrong email or password.' },
      errAlreadyReg:  { zh: '此 Email 已經註冊過了，請直接登入。', en: 'This email is already registered — please sign in.' },
      errWeakPwd:     { zh: '密碼強度不足，請至少 8 個字元。', en: 'Password too weak — use at least 8 characters.' },
      errNotConfirmed:{ zh: '請先完成 Email 驗證。', en: 'Please verify your email first.' },
      errMailRate:    { zh: '驗證信寄送已達上限（Supabase 免費方案每小時約 2~4 封）。請等 1 小時，或到 Supabase → Authentication → Providers → Email 關閉「Confirm email」後再試。',
                        en: 'Email sending limit reached (on the Supabase free plan that is roughly 2–4 emails per hour). Wait an hour, or turn off "Confirm email" under Supabase → Authentication → Providers → Email.' },
      errReqRate:     { zh: '請求過於頻繁，請等 1~2 分鐘再試。', en: 'Too many requests — please wait 1–2 minutes.' },
      errTooMany:     { zh: '嘗試次數過多，請稍後再試。', en: 'Too many attempts — please try again later.' },
      errCloudMissing:{ zh: '尚未串接雲端後端，目前為本機模式。', en: 'No cloud backend connected — running in local mode.' },
      errNotAllowed:  { zh: '已取消或未在時限內完成驗證。', en: 'Cancelled, or the check timed out.' },
      errInvalidState:{ zh: '此 Passkey 已存在於本裝置。', en: 'This passkey already exists on this device.' },
      errNotSupported:{ zh: '此瀏覽器不支援 Passkey，請改用密碼登入。', en: 'This browser does not support Passkey — please sign in with a password.' },
      errAborted:     { zh: '操作已中止。', en: 'The operation was aborted.' },
      errFetchFailed: { zh: '後端服務尚未部署或暫時無法連線，請稍後再試（詳見 README 的 Edge Function 部署章節）。',
                        en: 'The backend is not deployed or is temporarily unreachable. Please try again later (see the Edge Function deployment section of the README).' },
      errBadEmail:    { zh: '此 Email 格式不被接受，請換一個信箱。', en: 'This email address is not accepted — please use a different one.' },
      errSignupOff:   { zh: '此專案已關閉註冊功能，請到 Supabase → Authentication → Providers 開啟 Email 註冊。',
                        en: 'Sign-up is disabled for this project. Enable email sign-up under Supabase → Authentication → Providers.' },
      errNoPasskeyReg:{ zh: '此帳號尚未註冊 Passkey，請先在「通行方式」中新增，或改用密碼登入。',
                        en: 'This account has no passkey yet — add one under Passkey, or sign in with a password.' },
      errPkExpired:   { zh: 'Passkey 驗證逾時，請重新嘗試。', en: 'The passkey check timed out — please try again.' },
      errPkInvalid:   { zh: 'Passkey 簽章驗證失敗，請重新嘗試。', en: 'Passkey signature verification failed — please try again.' },
      errUnknownCred: { zh: '找不到這組 Passkey。可能是換了裝置或重新註冊造成，請改用 Email + 密碼登入後重新新增 Passkey。',
                        en: 'Passkey not found. This may be due to a new device or re-registration — sign in with your email and password, then add the passkey again.' },
      errRpMismatch:  { zh: 'Passkey 的網域與目前網站不符（無法跨網域使用）。請改用 Email + 密碼登入。',
                        en: 'The passkey domain does not match this site (passkeys cannot cross domains). Please sign in with your email and password.' },
      errOriginDenied:{ zh: '目前的網址不在允許清單內。請從官網的會員頁面進入再試。',
                        en: 'This URL is not on the allow-list. Try again from the official member page.' },
      errCounterRegress:{ zh: '偵測到可能的憑證複製攻擊，Passkey 登入已拒絕。請改用 Email + 密碼登入。',
                        en: 'A possible credential-cloning attack was detected and the passkey sign-in was rejected. Please sign in with your email and password.' },
      errLoginRequired:{ zh: '請先登入後再執行這個操作。', en: 'Please sign in before performing this action.' },
      errPkVerifyFail:{ zh: 'Passkey 驗證發生錯誤，請重新嘗試或改用 Email + 密碼登入。',
                        en: 'The passkey check hit an error — try again, or sign in with your email and password.' },
      errNoServiceRole:{ zh: '後端尚未完成設定（缺少 service_role key），請聯絡管理員。',
                        en: 'The backend is not fully configured (missing the service_role key). Please contact the administrator.' },
      errEdgeHttp:    { zh: '後端服務暫時異常（HTTP 錯誤）。請稍後再試，或改用 Email + 密碼登入。',
                        en: 'The backend returned an HTTP error. Please try again shortly, or sign in with your email and password.' },
      msgCaptchaLocalShort: { zh: '⚠️ 機器人驗證後端尚未部署：本次僅完成前端驗證。',
                        en: '⚠️ The bot-check backend is not deployed: only the front-end check ran.' }
    },

    /* ===== 子站共用 ===== */
    app: {
      coreFeatures: { zh: '核心能力', en: 'Core features' },
      specs:        { zh: '規格', en: 'Specifications' },
      note:         { zh: '這個功能需要先登入 BAILAN ID。', en: 'Please sign in to BAILAN ID to use this feature.' }
    },

    /* ===== BAILAN TOOLS ===== */
    tools: {
      title:    { zh: 'BAILAN TOOLS', en: 'BAILAN TOOLS' },
      tagline:  { zh: '線上工具 · 數位服務', en: 'Online tools · Digital services' },
      desc:     { zh: '打開就能用的線上工具箱。免登入即可使用基本功能，登入後解鎖進階能力。',
                  en: 'A toolbox that works the moment you open it. Use it without signing in; sign in to unlock advanced features.' },
      privacy:  { zh: '所有處理都在你的裝置本機完成，檔案不會離開瀏覽器。',
                  en: 'All processing happens on your device — files never leave your browser.' },
      search:   { zh: '搜尋工具…', en: 'Search tools…' },
      all:      { zh: '全部工具', en: 'All tools' },
      results:  { zh: '個工具', en: 'tools' },
      noResult: { zh: '找不到符合的工具。', en: 'No matching tools.' },

      /* 各工具名稱 */
      t_json:    { zh: 'JSON 格式化', en: 'JSON Formatter' },
      t_json_d:  { zh: '格式化、檢查與修補 JSON', en: 'Format, validate and repair JSON' },
      t_img:     { zh: '圖片壓縮', en: 'Image Compressor' },
      t_img_d:   { zh: '在瀏覽器內壓縮圖片', en: 'Compress images right in the browser' },
      t_qr:      { zh: 'QR Code 產生器', en: 'QR Code Generator' },
      t_qr_d:    { zh: '把網址或文字轉成 QR Code', en: 'Turn URLs or text into a QR code' },
      t_pwd:     { zh: '密碼產生器', en: 'Password Generator' },
      t_pwd_d:   { zh: '產生高強度隨機密碼', en: 'Generate strong random passwords' },
      t_hash:    { zh: '雜湊計算', en: 'Hash Calculator' },
      t_hash_d:  { zh: 'MD5 / SHA-1 / SHA-256 / SHA-512', en: 'MD5 / SHA-1 / SHA-256 / SHA-512' },
      t_ts:      { zh: '時間戳轉換', en: 'Timestamp Converter' },
      t_ts_d:    { zh: 'Unix 時間戳與日期互轉', en: 'Unix timestamp to date and back' },
      t_diff:    { zh: '文字差異比對', en: 'Text Diff' },
      t_diff_d:  { zh: '逐行比對兩份文字的差異', en: 'Compare two texts line by line' },
      t_b64:     { zh: 'Base64 編解碼', en: 'Base64 Encode / Decode' },
      t_b64_d:   { zh: '文字與 Base64 互轉', en: 'Convert text to and from Base64' },
      t_color:   { zh: '色彩轉換', en: 'Color Converter' },
      t_color_d: { zh: 'HEX / RGB / HSL 互轉', en: 'HEX / RGB / HSL conversion' },
      t_uuid:    { zh: 'UUID 產生器', en: 'UUID Generator' },
      t_uuid_d:  { zh: '批次產生 v4 隨機 UUID', en: 'Batch-generate v4 random UUIDs' },
      t_case:    { zh: '大小寫轉換', en: 'Case Converter' },
      t_case_d:  { zh: '大寫、小寫、駝峰、蛇形', en: 'Upper, lower, camel and snake case' },

      /* 工具內文 */
      input:      { zh: '輸入', en: 'Input' },
      output:     { zh: '輸出', en: 'Output' },
      format:     { zh: '格式化', en: 'Format' },
      minify:     { zh: '壓縮', en: 'Minify' },
      validate:   { zh: '驗證 JSON', en: 'Validate JSON' },
      invalid:    { zh: 'JSON 格式錯誤', en: 'Invalid JSON' },
      valid:      { zh: 'JSON 格式正確', en: 'Valid JSON' },
      placeholderJson: { zh: '在此貼上 JSON…', en: 'Paste JSON here…' },
      quality:    { zh: '品質', en: 'Quality' },
      maxSize:    { zh: '最大寬度 (px)', en: 'Max width (px)' },
      before:     { zh: '壓縮前', en: 'Before' },
      after:      { zh: '壓縮後', en: 'After' },
      saved:      { zh: '節省', en: 'Saved' },
      textToQr:   { zh: '文字或網址', en: 'Text or URL' },
      qrSize:     { zh: '尺寸 (px)', en: 'Size (px)' },
      qrDownload: { zh: '下載 PNG', en: 'Download PNG' },
      length:     { zh: '長度', en: 'Length' },
      uppercase:  { zh: '大寫字母', en: 'Uppercase' },
      lowercase:  { zh: '小寫字母', en: 'Lowercase' },
      numbers:    { zh: '數字', en: 'Numbers' },
      symbols:    { zh: '符號', en: 'Symbols' },
      generate:   { zh: '產生', en: 'Generate' },
      algorithm:  { zh: '演算法', en: 'Algorithm' },
      hashInput:  { zh: '要計算的文字', en: 'Text to hash' },
      unix:       { zh: 'Unix 時間戳（秒）', en: 'Unix timestamp (seconds)' },
      millis:     { zh: '毫秒時間戳', en: 'Milliseconds' },
      datetime:   { zh: '日期時間', en: 'Date & time' },
      now:        { zh: '現在', en: 'Now' },
      textA:      { zh: '原始文字', en: 'Original text' },
      textB:      { zh: '比較文字', en: 'Compare with' },
      compare:    { zh: '比對', en: 'Compare' },
      same:       { zh: '兩者相同', en: 'Both texts are identical' },
      differ:     { zh: '找到差異', en: 'differences found' },
      encode:     { zh: '編碼', en: 'Encode' },
      decode:     { zh: '解碼', en: 'Decode' },
      hex:        { zh: 'HEX', en: 'HEX' },
      rgb:        { zh: 'RGB', en: 'RGB' },
      hsl:        { zh: 'HSL', en: 'HSL' },
      count:      { zh: '產生數量', en: 'Count' },
      uCase:      { zh: '大寫', en: 'UPPERCASE' },
      lCase:      { zh: '小寫', en: 'lowercase' },
      camel:      { zh: '駝峰', en: 'camelCase' },
      pascal:     { zh: '帕斯卡', en: 'PascalCase' },
      snake:      { zh: '蛇形', en: 'snake_case' },
      kebab:      { zh: '短橫線', en: 'kebab-case' },
      title:      { zh: '句首大寫', en: 'Title Case' }
    },

    /* ===== 藍圖（blueprint.html） ===== */
    bp: {
      docTitle:    { zh: 'BAILAN 品牌與技術發展藍圖 · v1.0', en: 'BAILAN Brand & Technology Blueprint · v1.0' },
      confidential:{ zh: 'CONFIDENTIAL · 內部策略文件 v1.0', en: 'CONFIDENTIAL · Internal Strategy Doc v1.0' },
      h1a:         { zh: 'BAILAN 品牌與', en: 'BAILAN Brand &' },
      h1b:         { zh: '技術發展藍圖', en: 'Technology Blueprint' },
      lede:        { zh: '本文件定義擺爛科技的集團品牌架構、中央帳號系統（BAILAN ID）技術藍圖，以及從單一官網走向集團化營運的三階段路線。文件同時作為對外招商與對內執行的共同語言。',
                      en: 'This document defines the group brand architecture of Bailan Technology, the technical blueprint of the central account system (BAILAN ID), and the three-phase roadmap from a single website to group-scale operations. It serves as shared language for both external partners and internal execution.' },
      nav: {
        home:      { zh: '首頁', en: 'Home' },
        position:  { zh: '品牌定位', en: 'Positioning' },
        sso:       { zh: 'SSO 架構', en: 'SSO Architecture' },
        plan:      { zh: '落地規劃', en: 'Roadmap' },
        terms:     { zh: '使用條款', en: 'Terms' }
      },
      pills: {
        brand:  { zh: '品牌策略', en: 'Brand Strategy' },
        sso:    { zh: 'SSO / OIDC', en: 'SSO / OIDC' },
        matrix: { zh: '產品矩陣', en: 'Product Matrix' },
        phase:  { zh: '三階段路線', en: '3-Phase Roadmap' },
        terms:  { zh: '條款草案', en: 'Terms Draft' }
      },
      sec1: {
        eyebrow: { zh: '01 · Positioning', en: '01 · Positioning' },
        title:   { zh: '品牌定位與生態系概述', en: 'Brand Positioning & Ecosystem Overview' },
        desc:    { zh: 'BAILAN 是一個科技集團品牌，而非單一網路商店。它的價值不在「賣了什麼」，而在「使用者願不願意把數位生活的一部分交給它」。',
                   en: 'BAILAN is a technology group brand, not a single online store. Its value lies not in "what it sells," but in "whether users are willing to entrust a part of their digital life to it."' }
      }
    }
  };

  /* ---------- 狀態 ---------- */
  var current = 'zh';
  var listeners = [];

  /* ---------- 語言區塊顯示（.lang-zh / .lang-en） ----------
     長篇文件（如 blueprint）用整段包裹的方式做雙語。
     顯示規則完全由 CSS 的 html[lang] 判定，JS 不碰 inline style，
     避免兩邊打架造成切換無效。
  ------------------------------------------------- */
  function applyLangBlocks(scope) {
    var host = scope || document;
    var zhs = host.querySelectorAll('.lang-zh');
    var ens = host.querySelectorAll('.lang-en');
    for (var i = 0; i < zhs.length; i++) {
      zhs[i].setAttribute('data-lang-visible', current === 'zh' ? '1' : '0');
    }
    for (var j = 0; j < ens.length; j++) {
      ens[j].setAttribute('data-lang-visible', current === 'en' ? '1' : '0');
    }
  }

  function detect() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved && LANGS.indexOf(saved) !== -1) return saved;
    } catch (e) {}
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    if (/^en/i.test(nav)) return 'en';
    return 'zh';
  }

  function t(key, lang) {
    var parts = String(key).split('.');
    var node = DICT;
    for (var i = 0; i < parts.length; i++) {
      if (!node) return key;
      node = node[parts[i]];
    }
    if (!node) return key;
    if (typeof node === 'string') return node;
    var l = lang || current;
    return node[l] || node.zh || node.en || key;
  }

  /* 套用到頁面上所有 data-i18n 元素 */
  function apply(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var key = el.getAttribute('data-i18n');
      if (!key) continue;
      if (el.hasAttribute('data-i18n-html')) {
        el.innerHTML = t(key);
      } else {
        el.textContent = t(key);
      }
    }
    var attrNodes = scope.querySelectorAll('[data-i18n-attr]');
    for (var j = 0; j < attrNodes.length; j++) {
      var node = attrNodes[j];
      var spec = node.getAttribute('data-i18n-attr');
      if (!spec) continue;
      spec.split(',').forEach(function (pair) {
        var bits = pair.split(':');
        if (bits.length !== 2) return;
        var attr = bits[0].trim();
        var key2 = bits[1].trim();
        node.setAttribute(attr, t(key2));
      });
    }
    // 語言區塊顯示（.lang-zh / .lang-en）
    applyLangBlocks(scope);
    // 語言切換按鈕
    var switches = scope.querySelectorAll('[data-lang-switch]');
    for (var k = 0; k < switches.length; k++) {
      var sw = switches[k];
      if (sw.getAttribute('data-lang-ready') === '1') continue;
      sw.setAttribute('data-lang-ready', '1');
      sw.innerHTML = '';
      var wrap = document.createElement('div');
      wrap.className = 'lang-switch';
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', 'Language / 語言');
      LANGS.forEach(function (lang) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'lang-btn' + (lang === current ? ' active' : '');
        b.setAttribute('data-lang', lang);
        b.textContent = lang === 'zh' ? '中文' : 'EN';
        b.setAttribute('aria-pressed', lang === current ? 'true' : 'false');
        b.addEventListener('click', function (e) {
          e.preventDefault();
          setLang(lang);
        });
        wrap.appendChild(b);
      });
      sw.appendChild(wrap);
    }
  }

  function setLang(lang) {
    if (LANGS.indexOf(lang) === -1) lang = 'zh';
    current = lang;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
    document.documentElement.setAttribute('lang', lang === 'zh' ? 'zh-Hant' : 'en');
    apply(document);
    // 更新按鈕選取狀態
    var btns = document.querySelectorAll('[data-lang]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var on = b.getAttribute('data-lang') === lang;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    listeners.forEach(function (fn) { try { fn(lang); } catch (e) {} });
  }

  /* 監聽跨頁/同頁變更（storage event 涵蓋其他分頁） */
  window.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY && e.newValue && LANGS.indexOf(e.newValue) !== -1) {
      if (e.newValue !== current) setLang(e.newValue);
    }
  });

  /* 公開 API */
  global.BAILAN_I18N = {
    t: t,
    get lang() { return current; },
    setLang: setLang,
    apply: apply,
    injectLogos: injectLogos,
    onChange: function (fn) { listeners.push(fn); },
    dict: DICT
  };

  /* ---------- 文字 Logo 注入 ----------
     所有站點用 <span class="bl-logo"></span> 即可取得
     清晰、不糊、零網路請求的品牌標誌。
  ------------------------------------------------- */
  function injectLogos(scope) {
    var host = scope || document;
    var nodes = host.querySelectorAll('.bl-logo:not([data-logo-ready])');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      el.setAttribute('data-logo-ready', '1');
      var variant = el.getAttribute('data-variant') || '';
      var cls = 'bl-logo' + (variant ? ' ' + variant : '');
      el.className = cls;
      el.innerHTML =
        '<span class="bl-logo-mark" aria-hidden="true">B</span>' +
        '<span class="bl-logo-text">' +
          '<span class="bl-logo-name">BAILAN</span>' +
          '<span class="bl-logo-sub">擺爛科技</span>' +
        '</span>';
    }
  }

  /* 自動初始化 */
  function init() {
    current = detect();
    document.documentElement.setAttribute('lang', current === 'zh' ? 'zh-Hant' : 'en');
    apply(document);
    injectLogos(document);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
