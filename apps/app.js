/* =========================================================
   BAILAN 子站 · 動態填充
   ---------------------------------------------------------
   讀取 registry 中對應的 app 紀錄，填充名稱/圖示/說明/規格
   並依登入狀態調整 CTA 與提示
   雙語：所有文字依當前語言渲染，切換語言即時重繪
   ========================================================= */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var CFG = window.BAILAN_CONFIG || {};
  var key = document.body.getAttribute('data-app') || '';

  /* 每個子站的規格表（依 app key），k/v 皆為 {zh,en} */
  var SPECS = {
    id: [
      { k: { zh: '登入方式', en: 'Sign-in methods' }, v: { zh: 'Email / 密碼 · Passkey', en: 'Email / password · Passkey' } },
      { k: { zh: '識別指標', en: 'Identifiers' }, v: { zh: '會員編號 · 等級 · 頭像', en: 'Member number · Tier · Avatar' } },
      { k: { zh: '通行範圍', en: 'Valid across' }, v: { zh: '全部產品線', en: 'All product lines' } },
      { k: { zh: '技術基礎', en: 'Built on' }, v: { zh: 'Supabase Auth + RLS', en: 'Supabase Auth + RLS' } }
    ],
    cloud: [
      { k: { zh: '隔離方式', en: 'Isolation' }, v: { zh: '以 user_id 為界', en: 'Scoped by user_id' } },
      { k: { zh: '配額來源', en: 'Quota source' }, v: { zh: '會員等級 tier', en: 'Membership tier' } },
      { k: { zh: '存取方式', en: 'Access' }, v: { zh: '登入後上傳 / 下載', en: 'Upload / download after sign-in' } },
      { k: { zh: '檔案管理', en: 'File management' }, v: { zh: '資料夾 · 搜尋 · 拖放上傳', en: 'Folders · Search · Drag-and-drop' } }
    ],
    know: [
      { k: { zh: '內容類型', en: 'Content types' }, v: { zh: '個人筆記 · 公開知識庫', en: 'Personal notes · Public knowledge base' } },
      { k: { zh: '配額控管', en: 'Quota control' }, v: { zh: '依會員等級', en: 'By membership tier' } },
      { k: { zh: '存取方式', en: 'Access' }, v: { zh: '登入後同步', en: 'Syncs after sign-in' } },
      { k: { zh: '開發階段', en: 'Stage' }, v: { zh: '第二階段', en: 'Phase 2' } }
    ],
    tools: [
      { k: { zh: '使用門檻', en: 'Access' }, v: { zh: '免登入可用', en: 'No sign-in required' } },
      { k: { zh: '進階功能', en: 'Advanced' }, v: { zh: '登入後解鎖', en: 'Unlocked after sign-in' } },
      { k: { zh: '內容類型', en: 'Content types' }, v: { zh: '圖片 / 文件轉換', en: 'Image / document conversion' } },
      { k: { zh: '開發階段', en: 'Stage' }, v: { zh: '第二階段', en: 'Phase 2' } }
    ],
    store: [
      { k: { zh: '商品型態', en: 'Product types' }, v: { zh: '授權碼 · 虛擬商品', en: 'Licence keys · Virtual goods' } },
      { k: { zh: '訂單歸屬', en: 'Orders attached to' }, v: { zh: '掛在 user_id', en: 'user_id' } },
      { k: { zh: '涵蓋範圍', en: 'Coverage' }, v: { zh: '數位商品 · 數位發票', en: 'Digital goods · Digital invoices' } },
      { k: { zh: '開發階段', en: 'Stage' }, v: { zh: '第二階段', en: 'Phase 2' } }
    ],
    ai: [
      { k: { zh: '功能型態', en: 'Capabilities' }, v: { zh: '對話 · 自動化工作流', en: 'Chat · Automated workflows' } },
      { k: { zh: '模型選擇', en: 'Model selection' }, v: { zh: '依會員等級', en: 'By membership tier' } },
      { k: { zh: '額度控管', en: 'Quota control' }, v: { zh: '依方案 tier', en: 'By plan tier' } },
      { k: { zh: '開發階段', en: 'Stage' }, v: { zh: '第三階段', en: 'Phase 3' } }
    ]
  };

  /* 功能卡片說明：依 app key → { 中文功能名: {zh,en} 說明 } */
  var FEATURE_DESC = {
    id: {
      'Email / 密碼登入': { zh: '標準帳號密碼驗證，並支援 Passkey', en: 'Standard email and password verification, with Passkey support' },
      'Passkey（Face ID / Touch ID / 指紋）': { zh: '生物辨識，密碼不必記憶', en: 'Biometrics — no password to remember' },
      '會員編號 · 等級 · 頭像': { zh: '註冊即自動配發會員編號', en: 'A member number is issued automatically on sign-up' }
    },
    cloud: {
      '檔案上傳 / 下載': { zh: '支援拖放上傳，下載連結一小時有效', en: 'Drag-and-drop upload; download links last one hour' },
      '以 user_id 隔離空間': { zh: '資料以 RLS 分隔，每個人只看得到自己的檔案', en: 'Rows are split by RLS — you only ever see your own files' },
      '配額依 tier 調整': { zh: '免費 100MB，Pro 5GB，VIP 50GB', en: '100MB free, 5GB on Pro, 50GB on VIP' }
    }
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function rgbOf(hex) {
    var h = (hex || '#4c7dff').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function lang() {
    return (window.BAILAN_I18N && window.BAILAN_I18N.lang === 'en') ? 'en' : 'zh';
  }

  /* 讀取可能是 {zh,en} 或純字串的欄位 */
  function loc(field) {
    if (field == null) return '';
    if (typeof field === 'string') return field;
    return field[lang()] || field.zh || field.en || '';
  }

  function t(key2) {
    var I = window.BAILAN_I18N;
    return I ? I.t(key2) : key2;
  }

  var appData = null;

  /* ---------------------------------------------------------
     渲染
     --------------------------------------------------------- */
  function renderFeatures() {
    var fbox = $('appFeatures');
    if (!fbox || !appData || !appData.features) return;
    fbox.innerHTML = '';
    appData.features.forEach(function (f) {
      var nameText = loc(f);
      var card = el('div', 'app-feature');
      var ic = el('div', 'app-feature-ic');
      ic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L19 7"/></svg>';
      var body = el('div', 'app-feature-body');
      body.appendChild(el('p', 'app-feature-name', nameText));
      var map = FEATURE_DESC[key] || {};
      var d = map[nameText] || map[loc(f)] || '';
      var dText = (d && typeof d === 'object') ? loc(d) : (d || '');
      if (dText) body.appendChild(el('p', 'app-feature-desc', dText));
      card.appendChild(ic);
      card.appendChild(body);
      fbox.appendChild(card);
    });
  }

  function renderSpecs() {
    var sbox = $('appSpecs');
    var specs = SPECS[key] || [];
    if (!sbox || !specs.length) return;
    sbox.innerHTML = '';
    specs.forEach(function (s) {
      var card = el('div', 'app-spec');
      card.appendChild(el('div', 'app-spec-k', loc(s.k)));
      card.appendChild(el('div', 'app-spec-v', loc(s.v)));
      sbox.appendChild(card);
    });
  }

  function renderHero() {
    if (!appData) return;
    var tag = document.querySelector('.app-tag');
    var desc = document.querySelector('.app-desc');
    var eyebrow = document.querySelector('.app-eyebrow');
    if (tag) {
      tag.innerHTML = '<span class="lang lang-zh">' + escapeText(locOf(appData.tagline, 'zh')) +
        '</span><span class="lang lang-en">' + escapeText(locOf(appData.tagline, 'en')) + '</span>';
    }
    if (desc) {
      desc.innerHTML = '<span class="lang lang-zh">' + escapeText(locOf(appData.desc, 'zh')) +
        '</span><span class="lang lang-en">' + escapeText(locOf(appData.desc, 'en')) + '</span>';
    }
    if (eyebrow) {
      var s = appData.statusLabel;
      if (s && typeof s === 'object') {
        eyebrow.innerHTML = '<span class="app-dot"></span><span class="lang lang-zh">' + escapeText(s.zh || '') +
          '</span><span class="lang lang-en">' + escapeText(s.en || '') + '</span>';
      }
    }
    if (window.BAILAN_I18N) window.BAILAN_I18N.apply(document);
  }

  function escapeText(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* 依語言取欄位（指定語言，不用目前語言） */
  function locOf(field, l) {
    if (field == null) return '';
    if (typeof field === 'string') return field;
    return field[l] || field.zh || field.en || '';
  }

  /* ---------------------------------------------------------
     載入 registry
     --------------------------------------------------------- */
  fetch('../../app/apps.registry.json', { cache: 'no-cache' })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var app = null;
      (data.apps || []).forEach(function (a) { if (a.key === key) app = a; });
      if (!app) return;
      appData = app;

      var rgb = rgbOf(app.accent);
      var root = document.documentElement.style;
      root.setProperty('--accent', app.accent || '#4c7dff');
      root.setProperty('--accent-soft',
        'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',.16)');

      document.title = loc(app.name) + ' · BAILAN';

      renderHero();
      renderFeatures();
      renderSpecs();

      // CTA：需要登入的 app 在未登入時導向登入頁
      var cta = document.querySelector('.app-btn.primary');
      if (cta) {
        cta.setAttribute('data-requires-login', app.requiresLogin ? '1' : '0');
        if (!app.requiresLogin) {
          cta.setAttribute('href', '#features');
          if (!cta.dataset.bound) {
            cta.dataset.bound = '1';
            cta.addEventListener('click', function (e) {
              e.preventDefault();
              var tg = document.getElementById('appFeatures');
              if (tg) tg.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
          }
        }
      }
    })
    .catch(function (e) { console.warn('[BAILAN] registry 載入失敗：', e); })
    .then(initAuth);

  /* 語言切換 → 重繪 */
  function initLangWatch() {
    if (!window.BAILAN_I18N) return;
    window.BAILAN_I18N.onChange(function () {
      renderHero();
      renderFeatures();
      renderSpecs();
      setNote(state.needLogin);
      var cta = document.querySelector('.app-btn.primary');
      if (cta && appData && !appData.requiresLogin) {
        cta.textContent = t('common.startUsing');
      }
    });
  }

  /* ---------------------------------------------------------
     登入狀態
     --------------------------------------------------------- */
  var state = { needLogin: true };

  function initAuth() {
    var SUPA = CFG.supabase;
    if (!SUPA || !SUPA.url || !SUPA.publishableKey) { setNote(true); return; }
    if (!window.supabase || !window.supabase.createClient) { setNote(true); return; }

    var client = window.supabase.createClient(SUPA.url, SUPA.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true }
    });

    client.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session && r.data.session.user) {
        setNote(false);
        var cta = document.querySelector('.app-btn.primary');
        if (cta) cta.setAttribute('href', '../../app/');
        var barCta = document.querySelector('.app-bar-cta');
        if (barCta) {
          barCta.textContent = 'Hub';
          barCta.setAttribute('href', '../../app/');
        }
      } else {
        setNote(true);
      }
    }).catch(function () { setNote(true); });
  }

  function setNote(needLogin) {
    state.needLogin = needLogin;
    var note = $('appNote');
    var txt = $('appNoteText');
    if (!note || !txt) return;
    var ic = note.querySelector('.app-note-ic');
    if (needLogin) {
      note.classList.remove('ok');
      txt.textContent = t('common.loginNeeded');
      if (ic) ic.setAttribute('data-icon', 'settings');
    } else {
      note.classList.add('ok');
      txt.textContent = t('common.loggedIn');
      if (ic) ic.setAttribute('data-icon', 'id');
    }
    paintIcons();
  }

  function paintIcons() {
    var map = window.BAILAN_ICONS || {};
    var nodes = document.querySelectorAll('[data-icon]');
    for (var i = 0; i < nodes.length; i++) {
      var el2 = nodes[i];
      var k = el2.getAttribute('data-icon');
      if (map[k]) el2.innerHTML = '<span class="ic-svg">' + map[k] + '</span>';
    }
  }

  /* ---------------------------------------------------------
     登入連結帶 returnUrl
     ---------------------------------------------------------
     讓 id/ 頁面知道「登入完要回來」，
     否則使用者登入後會停在 id/ 頁面，產品子站看起來像沒登入。
     ---------------------------------------------------------
     */
  function loginHref() {
    var back = location.pathname + location.search + location.hash;
    return '../../id/?next=' + encodeURIComponent(back);
  }

  function initLoginLinks() {
    var links = document.querySelectorAll('a[href="../../id/"], a[href="../../id/index.html"]');
    for (var i = 0; i < links.length; i++) {
      links[i].setAttribute('href', loginHref());
    }
  }

  initLoginLinks();
  initLangWatch();
})();
