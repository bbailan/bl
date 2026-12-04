/* =========================================================
   BAILAN 子站 · 動態填充
   ---------------------------------------------------------
   讀取 registry 中對應的 app 紀錄，填充名稱/圖示/說明/規格
   並依登入狀態調整 CTA 與提示
   ========================================================= */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var CFG = window.BAILAN_CONFIG || {};
  var key = document.body.getAttribute('data-app') || '';

  /* 每個子站的規格表（依 app key） */
  var SPECS = {
    id: [
      { k: '登入方式', v: 'Email / 密碼 · Passkey' },
      { k: '識別指標', v: '會員編號 · 等級 · 頭像' },
      { k: '通行範圍', v: '全部產品線' },
      { k: '技術基礎', v: 'Supabase Auth + RLS' }
    ],
    cloud: [
      { k: '隔離方式', v: '以 user_id 為界' },
      { k: '配額來源', v: '會員等級 tier' },
      { k: '存取方式', v: '登入後上傳 / 下載' },
      { k: '開發階段', v: '第二階段' }
    ],
    know: [
      { k: '內容類型', v: '個人筆記 · 公開知識庫' },
      { k: '配額控管', v: '依會員等級' },
      { k: '存取方式', v: '登入後同步' },
      { k: '開發階段', v: '第二階段' }
    ],
    tools: [
      { k: '使用門檻', v: '免登入可用' },
      { k: '進階功能', v: '登入後解鎖' },
      { k: '內容類型', v: '圖片 / 文件轉換' },
      { k: '開發階段', v: '第二階段' }
    ],
    store: [
      { k: '商品型態', v: '授權碼 · 虛擬商品' },
      { k: '訂單歸屬', v: '掛在 user_id' },
      { k: '涵蓋範圍', v: '數位商品 · 數位發票' },
      { k: '開發階段', v: '第二階段' }
    ],
    ai: [
      { k: '功能型態', v: '對話 · 自動化工作流' },
      { k: '模型選擇', v: '依會員等級' },
      { k: '額度控管', v: '依方案 tier' },
      { k: '開發階段', v: '第三階段' }
    ]
  };

  /* 功能卡片的說明（依 app key） */
  var FEATURE_DESC = {
    id: {
      'Email / 密碼登入': '標準帳號密碼驗證，並支援 Passkey',
      'Passkey（Face ID / Touch ID / 指紋）': '生物辨識，密碼不必記憶',
      '會員編號 · 等級 · 頭像': '註冊即自動配發會員編號'
    }
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function rgbOf(hex) {
    var h = (hex || '#4c7dff').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  /* ---------------------------------------------------------
     載入 registry 並填充
     --------------------------------------------------------- */
  fetch('../../hub/apps.registry.json', { cache: 'no-cache' })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var app = null;
      (data.apps || []).forEach(function (a) { if (a.key === key) app = a; });
      if (!app) return;

      var rgb = rgbOf(app.accent);
      var root = document.documentElement.style;
      root.setProperty('--accent', app.accent || '#4c7dff');
      root.setProperty('--accent-soft',
        'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',.16)');

      document.title = app.name + ' · BAILAN';

      // 功能
      var fbox = $('appFeatures');
      if (fbox && app.features) {
        fbox.innerHTML = '';
        app.features.forEach(function (f) {
          var card = el('div', 'app-feature');
          var ic = el('div', 'app-feature-ic', '✓');
          var body = el('div', 'app-feature-body');
          body.appendChild(el('p', 'app-feature-name', f));
          var d = (FEATURE_DESC[key] && FEATURE_DESC[key][f]) || '';
          if (d) body.appendChild(el('p', 'app-feature-desc', d));
          card.appendChild(ic);
          card.appendChild(body);
          fbox.appendChild(card);
        });
      }

      // 規格
      var sbox = $('appSpecs');
      var specs = SPECS[key] || [];
      if (sbox && specs.length) {
        sbox.innerHTML = '';
        specs.forEach(function (s) {
          var card = el('div', 'app-spec');
          card.appendChild(el('div', 'app-spec-k', s.k));
          card.appendChild(el('div', 'app-spec-v', s.v));
          sbox.appendChild(card);
        });
      }

      // CTA：需要登入的 app 在未登入時導向登入頁
      var cta = document.querySelector('.app-btn.primary');
      if (cta) {
        cta.setAttribute('data-requires-login', app.requiresLogin ? '1' : '0');
        if (!app.requiresLogin) {
          cta.textContent = '開始使用';
          cta.setAttribute('href', '#features');
          cta.addEventListener('click', function (e) {
            e.preventDefault();
            var t = document.getElementById('appFeatures');
            if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        }
      }
    })
    .catch(function (e) { console.warn('[BAILAN] registry 載入失敗：', e); })
    .then(initAuth);

  /* ---------------------------------------------------------
     登入狀態
     --------------------------------------------------------- */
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
        // 已登入 → CTA 指向 hub
        var cta = document.querySelector('.app-btn.primary');
        if (cta) cta.setAttribute('href', '../../hub/');
        var barCta = document.querySelector('.app-bar-cta');
        if (barCta) {
          barCta.textContent = 'Hub';
          barCta.setAttribute('href', '../../hub/');
        }
      } else {
        setNote(true);
      }
    }).catch(function () { setNote(true); });
  }

  function setNote(needLogin) {
    var note = $('appNote');
    var txt = $('appNoteText');
    if (!note || !txt) return;
    if (needLogin) {
      note.classList.remove('ok');
      txt.textContent = '這個功能需要先登入 BAILAN ID。';
      var ic = note.querySelector('.app-note-ic');
      if (ic) ic.textContent = '🔒';
    } else {
      note.classList.add('ok');
      txt.textContent = '已登入，權限已解鎖。';
      var ic2 = note.querySelector('.app-note-ic');
      if (ic2) ic2.textContent = '✅';
    }
  }
})();
