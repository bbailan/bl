/* =========================================================
   BAILAN · Web App 殼邏輯
   ---------------------------------------------------------
   職責：
     1. 分頁路由（hash）—— 只切換 display，不重建 DOM
     2. 內容來源：apps.registry.json（預設） + localStorage（自訂）
     3. 搜尋 / 分類篩選
     4. 登入狀態（Supabase）
     5. 內建 App 管理員（新增 / 編輯 / 刪除 / 匯出）

   效能守則：
     · 卡片只渲染一次，切 tab 不重繪
     · 事件全部委派到容器，避免大量 listener
     · 動畫只用 transform / opacity，走 compositor
     · 任何單一功能失敗都 try/catch 隔離，不讓整頁崩潰
   ========================================================= */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var CFG = window.BAILAN_CONFIG || {};

  /* Supabase 設定：id/config.js 裡的結構是 CFG.supabase.{url,publishableKey}。
     舊版這裡讀 CFG.supabaseUrl / CFG.anonKey → 永遠拿不到值，
     導致主畫面從來沒有真的連上後端，登入狀態也不會同步。 */
  var SUPA = (CFG.supabase && CFG.supabase.url && CFG.supabase.publishableKey)
    ? CFG.supabase : null;

  var TABS = ['apps', 'tools', 'account', 'more'];

  var state = {
    registry: null,
    apps: [],
    filter: 'all',
    query: '',
    user: null,
    profile: null,
    tab: 'apps'
  };

  /* ---------------------------------------------------------
     0. 小工具
     --------------------------------------------------------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hexToRgba(hex, alpha) {
    var h = String(hex || '#5b8cff').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) n = 0x5b8cff;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function t(key) {
    var I = window.BAILAN_I18N;
    return I ? I.t(key) : key;
  }

  function isEn() {
    return !!(window.BAILAN_I18N && window.BAILAN_I18N.lang === 'en');
  }

  /** 讀取可能是 {zh,en} 物件或純字串的欄位 */
  function loc(field) {
    if (field == null) return '';
    if (typeof field === 'string') return field;
    return field[isEn() ? 'en' : 'zh'] || field.zh || field.en || '';
  }

  /** 圖示：優先 SVG（跨裝置一致），fallback emoji */
  function iconHtml(a) {
    var key = a.icon || '';
    var map = window.BAILAN_ICONS || {};
    if (map[key]) return '<span class="ic-svg">' + map[key] + '</span>';
    if (key && map.link) return '<span class="ic-svg">' + map.link + '</span>';
    return '<span class="ic-emoji">' + esc(key || '🔗') + '</span>';
  }

  function appHref(a) {
    var u = a.url || '';
    if (!u) return '#';
    // 相對路徑補上 app/ 前綴（自訂 App 常見情況）
    if (u.indexOf('./') === 0) return u.slice(1);
    return u;
  }

  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function safe(fn, label) {
    return function () {
      try { return fn.apply(this, arguments); }
      catch (e) { console.error('[BAILAN APP] ' + (label || 'error') + ':', e); }
    };
  }

  /* ---------------------------------------------------------
     1. 清單來源（唯一來源：apps.registry.json）
     --------------------------------------------------------- */
  function mergeApps() {
    state.apps = (state.registry && state.registry.apps) || [];
  }

  /* ---------------------------------------------------------
     2. 分頁路由
     --------------------------------------------------------- */
  /* 捲動容器是 .stage，不是 window */
  function scrollTop(smooth) {
    var stage = $('stage');
    if (stage) {
      if (smooth && stage.scrollTo) stage.scrollTo({ top: 0, behavior: 'smooth' });
      else stage.scrollTop = 0;
      return;
    }
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  }

  function showTab(tab, force) {
    if (TABS.indexOf(tab) === -1) tab = 'apps';
    if (state.tab === tab && !force) {
      scrollTop(true);
      return;
    }
    state.tab = tab;

    TABS.forEach(function (key) {
      var page = $('page-' + key);
      if (!page) return;
      if (key === tab) {
        page.hidden = false;
        // 重啟進場動畫
        page.style.animation = 'none';
        void page.offsetWidth;
        page.style.animation = '';
      } else {
        page.hidden = true;
      }
    });

    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var b = tabs[i];
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }

    updateTitle(tab);

    if (force !== false) {
      var hash = '#/' + tab;
      if (location.hash !== hash) {
        history.replaceState(null, '', hash);
      }
    }
    scrollTop(false);
  }

  function updateTitle(tab) {
    var map = {
      apps:    { zh: '產品群', en: 'Apps' },
      tools:   { zh: '工具箱', en: 'Toolbox' },
      account: { zh: '我的帳號', en: 'Account' },
      more:    { zh: '更多', en: 'More' }
    };
    var m = map[tab] || map.apps;
    var el = $('tbTitle');
    if (el) el.textContent = isEn() ? m.en : m.zh;
    var sub = $('tbSub');
    if (sub) sub.textContent = 'BAILAN';
  }

  function readHash() {
    var m = /^#\/([a-z]+)/i.exec(location.hash || '');
    return m ? m[1].toLowerCase() : 'apps';
  }

  function initRouter() {
    var bar = $('tabbar');
    if (bar) {
      bar.addEventListener('click', safe(function (e) {
        var btn = e.target.closest('.tab');
        if (!btn) return;
        showTab(btn.getAttribute('data-tab'));
      }, 'tabClick'));
    }
    window.addEventListener('hashchange', function () {
      showTab(readHash(), true);
    });
    showTab(readHash(), true);
  }

  /* ---------------------------------------------------------
     3. 搜尋列
     --------------------------------------------------------- */
  function openSearch() {
    var bar = $('searchbar');
    var input = $('searchInput');
    if (!bar) return;
    bar.hidden = false;
    if (input) {
      input.value = state.query;
      try { input.focus(); } catch (e) {}
    }
  }

  function closeSearch() {
    var bar = $('searchbar');
    if (!bar) return;
    bar.hidden = true;
    state.query = '';
    var input = $('searchInput');
    if (input) input.value = '';
    var clear = $('searchClear');
    if (clear) clear.hidden = true;
    renderApps();
  }

  function initSearch() {
    var btn = $('tbSearch');
    if (btn) btn.addEventListener('click', safe(openSearch, 'openSearch'));

    var cancel = $('searchCancel');
    if (cancel) cancel.addEventListener('click', safe(closeSearch, 'closeSearch'));

    var clear = $('searchClear');
    if (clear) clear.addEventListener('click', safe(function () {
      var input = $('searchInput');
      if (input) { input.value = ''; input.focus(); }
      state.query = '';
      renderApps();
    }, 'clearSearch'));

    var input = $('searchInput');
    if (input) {
      var timer = null;
      input.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          state.query = input.value;
          if (clear) clear.hidden = !input.value;
          renderApps();
        }, 110);
      });
      // 輸入時自動跳到應用頁
      input.addEventListener('focus', function () {
        if (state.tab !== 'apps') showTab('apps');
      });
    }

    // Esc 關閉
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('searchbar').hidden) closeSearch();
      if (e.key === '/' && state.tab === 'apps' && document.activeElement !== input) {
        e.preventDefault();
        openSearch();
      }
    });
  }

  /* ---------------------------------------------------------
     4. 渲染
     --------------------------------------------------------- */
  function catLabel(key) {
    var labels = (state.registry && state.registry.categoryLabels) || {};
    var l = labels[key];
    if (l) return loc(l);
    if (key === 'personal') return isEn() ? 'Personal' : '我的';
    if (key === 'all') return t('hub.filterAll');
    return key;
  }

  function accentVars(a) {
    var accent = a.accent || '#5b8cff';
    return '--accent:' + accent +
      ';--accent-soft:' + hexToRgba(accent, .15) +
      ';--accent-line:' + hexToRgba(accent, .28) +
      ';--accent-glow:' + hexToRgba(accent, .5);
  }

  /** App 圖示方塊（大圓角 + 漸層底 + 描邊光） */
  function iconBox(a, cls) {
    var accent = a.accent || '#5b8cff';
    var style = 'background:linear-gradient(140deg,' + hexToRgba(accent, .92) + ',' + hexToRgba(accent, .6) + ');' +
                '--accent-glow:' + hexToRgba(accent, .48) + ';';
    return '<div class="' + cls + '" style="' + style + '">' + iconHtml(a) + '</div>';
  }

  function matches(a, q) {
    if (!q) return true;
    /* name 現在是 {zh,en} 物件，要把兩種語言都納入搜尋範圍 */
    var parts = [a.key, a.category];
    ['name', 'shortName', 'tagline', 'desc'].forEach(function (k) {
      var v = a[k];
      if (v && typeof v === 'object') parts = parts.concat([v.zh, v.en]);
      else if (v) parts.push(v);
    });
    return parts.join(' ').toLowerCase().indexOf(q) !== -1;
  }

  function cellHtml(a) {
    var lock = a.requiresLogin && !state.user
      ? '<span class="app-lock"><svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span>'
      : '';
    /* 主標：中文短名（身份 / 雲端 / 知識…）
       副標：完整品牌名（BAILAN ID…）
       這樣中文介面不會滿版英文，但品牌識別仍然保留。 */
    var short = loc(a.shortName || a.name);
    var full = loc(a.fullName || a.name);
    var sub = (short && full && short !== full)
      ? '<span class="app-full">' + esc(full) + '</span>' : '';
    return '<a class="app-cell' + (a.requiresLogin && !state.user ? ' locked' : '') + '" href="' +
      esc(appHref(a)) + '">' +
      '<span class="app-ic-wrap">' + iconBox(a, 'app-ic') + lock + '</span>' +
      '<span class="app-name">' + esc(short) + '</span>' + sub +
    '</a>';
  }

  function renderApps() {
    var grid = $('appGrid');
    var sGrid = $('searchGrid');
    if (!grid) return;

    var q = state.query.trim().toLowerCase();
    var searching = q.length > 0;

    // 搜尋模式
    if (searching) {
      var sSec = $('searchSec');
      var sList = state.apps.filter(function (a) { return matches(a, q); });
      if (sGrid) sGrid.innerHTML = sList.map(cellHtml).join('');
      if (sSec) sSec.hidden = false;

      var allSec = $('allSec');
      var featSec = $('featuredSec');
      var catSec = $('catSec');
      if (allSec) allSec.hidden = true;
      if (featSec) featSec.hidden = true;
      if (catSec) catSec.hidden = true;

      var sCount = $('searchCount');
      if (sCount) sCount.textContent = sList.length + ' ' + (isEn() ? 'apps' : '個應用');

      var empty = $('appEmpty');
      if (!sList.length) {
        if (empty) {
          empty.hidden = false;
          var t1 = $('appEmptyTerm'), t2 = $('appEmptyTerm2');
          if (t1) t1.textContent = state.query;
          if (t2) t2.textContent = state.query;
        }
      } else if (empty) {
        empty.hidden = true;
      }
      return;
    }

    // 一般模式
    var sSec = $('searchSec');
    if (sSec) sSec.hidden = true;
    var empty = $('appEmpty');
    if (empty) empty.hidden = true;

    var allSec = $('allSec');
    var featSec = $('featuredSec');
    var catSec = $('catSec');
    if (allSec) allSec.hidden = false;
    if (featSec) featSec.hidden = false;
    if (catSec) catSec.hidden = false;

    // 分類篩選
    var list = state.apps.filter(function (a) {
      if (state.filter !== 'all' && a.category !== state.filter) return false;
      return true;
    });

    // 精選：預設產品線取前 6 個（自訂的排後面）
    var feat = state.apps.slice(0, 8);
    var fBox = $('featured');
    if (fBox) {
      fBox.innerHTML = feat.map(function (a) {
        /* 精選行：主標 = 短名（身份 / 雲端…），副標 = 說明 */
        var short = loc(a.shortName || a.name);
        var full = loc(a.fullName || a.name);
        var sub = (short && full && short !== full)
          ? '<span class="ft-full">' + esc(full) + '</span>' : '';
        return '<a class="ft" href="' + esc(appHref(a)) + '">' +
          iconBox(a, 'ft-ic') +
          '<span class="ft-name">' + esc(short) + '</span>' + sub +
          '<span class="ft-sub">' + esc(loc(a.tagline)) + '</span>' +
        '</a>';
      }).join('');
    }
    var fNote = $('featNote');
    if (fNote) fNote.textContent = isEn() ? 'Our products' : '自家產品';

    // 分類列
    renderCats();

    // 全部清單
    grid.innerHTML = list.map(cellHtml).join('');

    var count = $('allCount');
    if (count) count.textContent = list.length + ' ' + (isEn() ? 'apps' : '個應用');
  }

  function renderCats() {
    var box = $('catRow');
    if (!box) return;

    var cats = [{ key: 'all', label: t('hub.filterAll'), accent: '#5b8cff' }];
    var seen = {};
    state.apps.forEach(function (a) {
      if (a.category && !seen[a.category]) {
        seen[a.category] = true;
        cats.push({
          key: a.category,
          label: catLabel(a.category),
          accent: a.accent || '#5b8cff'
        });
      }
    });

    var map = window.BAILAN_ICONS || {};
    var catIcon = {
      all: 'grid', core: 'id', storage: 'cloud', knowledge: 'know',
      utility: 'tools', commerce: 'store', ai: 'ai', personal: 'link'
    };

    box.innerHTML = cats.map(function (c) {
      var iconKey = catIcon[c.key] || 'link';
      var inner = map[iconKey]
        ? '<span class="ic-svg">' + map[iconKey] + '</span>'
        : '<span class="ic-emoji">📁</span>';
      return '<button class="cat' + (c.key === state.filter ? ' active' : '') + '" type="button" ' +
        'data-cat="' + esc(c.key) + '" style="--accent:' + c.accent +
        ';--accent-soft:' + hexToRgba(c.accent, .15) +
        ';--accent-line:' + hexToRgba(c.accent, .28) + '">' +
        '<span class="cat-ic">' + inner + '</span>' +
        '<span class="cat-name">' + esc(c.label) + '</span>' +
      '</button>';
    }).join('');
  }

  function renderTools() {
    var box = $('toolList');
    if (!box) return;

    var tools = state.apps.filter(function (a) { return a.key === 'tools'; });
    if (!tools.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = tools.map(function (a) {
      return '<a class="tool-card" href="' + esc(appHref(a)) + '" style="' + accentVars(a) + '">' +
        '<span class="tool-ic">' + iconHtml(a) + '</span>' +
        '<span class="tool-txt"><b>' + esc(loc(a.shortName || a.name)) + '</b>' +
        '<i>' + esc(loc(a.tagline)) + '</i></span>' +
        '<span class="tool-go"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>' +
      '</a>';
    }).join('');

    // 快速連結
    var qBox = $('quickList');
    var links = (state.registry && state.registry.quickLinks) || [];
    if (qBox) {
      qBox.innerHTML = links.map(function (l) {
        var ic = (window.BAILAN_ICONS || {})[l.icon];
        return '<a class="lnk" href="' + esc(l.url) + '">' +
          '<span class="lnk-ic">' + (ic ? '<span class="ic-svg">' + ic + '</span>' : '<span class="ic-emoji">🔗</span>') + '</span>' +
          '<span class="lnk-txt"><b>' + esc(loc(l.label)) + '</b></span>' +
          '<span class="lnk-go"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>' +
        '</a>';
      }).join('');
    }
  }

  /* ---------------------------------------------------------
     5. 登入狀態
     --------------------------------------------------------- */
  function renderAccount() {
    var p = state.profile;
    var u = state.user;

    var av = $('accAvatar');
    var nm = $('accName');
    var em = $('accEmail');
    var tr = $('accTier');
    var entSection = $('entSection');
    var entList = $('entList');
    var actions = $('accActions');

    var tbUser = $('tbUser');
    var tbLogin = $('tbLogin');
    var tbLogout = $('tbLogout');

    if (u && p) {
      var name = p.display_name || (u.email ? u.email.split('@')[0] : 'B');
      if (av) av.textContent = name.charAt(0).toUpperCase();
      if (nm) nm.textContent = name;
      if (em) em.textContent = u.email || '';
      if (tr) {
        tr.hidden = false;
        tr.textContent = (p.tier || 'free').toUpperCase();
      }
      if (tbUser) tbUser.hidden = false;
      if (tbLogin) tbLogin.hidden = true;
      if (tbLogout) tbLogout.hidden = false;
      var tbAv = $('tbAvatar');
      if (tbAv) tbAv.textContent = name.charAt(0).toUpperCase();
      if (actions) actions.innerHTML = '';

      var svc = p.services || {};
      var list = state.apps.filter(function (a) { return svc[a.key]; });
      if (entSection && entList) {
        if (list.length) {
          entSection.hidden = false;
          entList.innerHTML = list.map(function (a) {
            return '<a class="lnk" href="' + esc(appHref(a)) + '" style="' + accentVars(a) + '">' +
              '<span class="lnk-ic" style="color:' + (a.accent || '#5b8cff') + '">' + iconHtml(a) + '</span>' +
              '<span class="lnk-txt"><b>' + esc(loc(a.shortName || a.name)) + '</b>' +
              '<i>' + esc(loc(a.tagline)) + '</i></span>' +
              '<span class="lnk-go"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>' +
            '</a>';
          }).join('');
        } else {
          entSection.hidden = true;
        }
      }
    } else {
      if (tbUser) tbUser.hidden = true;
      if (tbLogin) tbLogin.hidden = false;
      if (tbLogout) tbLogout.hidden = true;
      if (tr) tr.hidden = true;
      if (entSection) entSection.hidden = true;
      if (actions) {
        actions.innerHTML = '<a class="pill-btn primary" href="' + esc(loginHref()) + '" style="display:block;text-align:center;text-decoration:none;padding:13px 20px;font-size:14px;">' +
          '<span class="lang lang-zh">登入 BAILAN ID</span><span class="lang lang-en">Sign in to BAILAN ID</span></a>';
      }
    }
    initLoginLinks();
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[src="' + src + '"]')) return resolve();
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('script_load_failed: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function fetchProfile(client, uid) {
    return client.from('profiles')
      .select('id,email,display_name,avatar_url,member_no,tier,services')
      .eq('id', uid).maybeSingle()
      .then(function (res) {
        if (res && res.data) state.profile = res.data;
        return state.profile;
      })
      .catch(function () { return null; });
  }

  function initSupabase() {
    if (!SUPA) {
      console.warn('[BAILAN APP] 未設定 Supabase，改用離線模式');
      renderAccount();
      renderApps();
      return Promise.resolve(null);
    }
    return loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js')
      .then(function () {
        if (!window.supabase || !window.supabase.createClient) return null;
        /* ⚠️ storageKey 必須與 id/auth.js 相同，
           否則兩邊各自存一份 session，登入狀態不會同步。 */
        var client = window.supabase.createClient(SUPA.url, SUPA.publishableKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            storageKey: 'bailan.supabase.auth'
          }
        });
        window.__BL_CLIENT = client;
        return client.auth.getSession().then(function (res) {
          if (res && res.data && res.data.session) {
            state.user = res.data.session.user;
            return fetchProfile(client, state.user.id);
          }
          return null;
        }).then(function () {
          renderAccount();
          renderApps();
          client.auth.onAuthStateChange(function (event, session) {
            if (session && session.user) {
              state.user = session.user;
              fetchProfile(client, session.user.id).then(function () {
                renderAccount();
                renderApps();
              });
            } else {
              state.user = null;
              state.profile = null;
              renderAccount();
              renderApps();
            }
          });
        });
      })
      .catch(function (e) {
        console.warn('[BAILAN APP] Supabase 載入失敗（離線模式）：', e);
        renderAccount();
        renderApps();
      });
  }

  function initLogout() {
    var btn = $('tbLogout');
    if (!btn) return;
    btn.addEventListener('click', safe(function () {
      var client = window.__BL_CLIENT;
      if (!client) { location.href = '../id/'; return; }
      client.auth.signOut().then(function () {
        state.user = null;
        state.profile = null;
        renderAccount();
        renderApps();
      });
    }, 'logout'));
  }

  /* ---------------------------------------------------------
     6.5 登入連結帶 returnUrl
     ---------------------------------------------------------
     讓 id/ 頁面知道「登入完要回來」，
     否則使用者登入後會停在 id/ 頁面，主畫面看起來像沒登入。
     ---------------------------------------------------------
     */
  function loginHref() {
    /* 帶上目前頁面（含 hash tab），登入後可以回到同一個分頁 */
    var back = location.pathname + location.search + location.hash;
    return '../id/?next=' + encodeURIComponent(back);
  }

  function initLoginLinks() {
    /* 靜態 HTML 裡的登入連結 */
    var links = document.querySelectorAll('a[href="../id/"], a[href="../id/index.html"]');
    for (var i = 0; i < links.length; i++) {
      links[i].setAttribute('href', loginHref());
    }
    /* 動態產生的（renderAccount 裡的按鈕） */
    var actions = $('accActions');
    if (actions) {
      var dyn = actions.querySelectorAll('a[href^="../id/"]');
      for (var j = 0; j < dyn.length; j++) {
        dyn[j].setAttribute('href', loginHref());
      }
    }
  }

  /* ---------------------------------------------------------
     7. 其他
     --------------------------------------------------------- */
  function initScrollShadow() {
    var bar = $('topbar');
    if (!bar) return;
    var onScroll = function () {
      /* 捲動容器是 .stage（不是 window），
         所以要監聽它自己的捲動事件。 */
      var stage = $('stage');
      var y = stage ? stage.scrollTop : (window.pageYOffset || 0);
      if (y > 4) bar.classList.add('scrolled');
      else bar.classList.remove('scrolled');
    };
    var stage = $('stage');
    if (stage) stage.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function injectStaticIcons() {
    var nodes = document.querySelectorAll('[data-icon]');
    var map = window.BAILAN_ICONS || {};
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var k = el.getAttribute('data-icon');
      if (map[k]) el.innerHTML = '<span class="ic-svg">' + map[k] + '</span>';
    }
  }

  function initLangWatch() {
    if (!window.BAILAN_I18N) return;
    window.BAILAN_I18N.onChange(safe(function () {
      updateTitle(state.tab);
      renderApps();
      renderTools();
      renderAccount();
    }, 'langChange'));
  }

  /* ---------------------------------------------------------
     8. 啟動
     --------------------------------------------------------- */
  function loadRegistry() {
    return fetch('./apps.registry.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('registry_http_' + r.status);
        return r.json();
      })
      .then(function (data) {
        state.registry = data;
        mergeApps();
        renderApps();
        renderTools();
        return data;
      })
      .catch(function (err) {
        console.error('[BAILAN APP] registry 載入失敗：', err);
        var g = $('appGrid');
        if (g) {
          g.innerHTML = '<div class="empty" style="grid-column:1/-1">' +
            '<span class="empty-ic">⚠️</span>' +
            '<p>' + esc(t('hub.loadFailed')) + '</p></div>';
        }
        throw err;
      });
  }

  function boot() {
    initRouter();
    initSearch();
    initLogout();
    initLangWatch();
    initScrollShadow();
    initLoginLinks();
    injectStaticIcons();
    renderAccount();

    loadRegistry()
      .then(initSupabase)
      .catch(function () { initSupabase(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
