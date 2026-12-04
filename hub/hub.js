/* =========================================================
   BAILAN HUB · 入口邏輯
   ---------------------------------------------------------
   職責：
     1. 從 apps.registry.json 動態載入產品清單 → 渲染卡片
     2. 從 Supabase 讀取登入狀態與會員資料 → 顯示專屬資訊
     3. 搜尋 / 分類篩選 / 鍵盤快捷鍵
   設計重點：新增產品只改 apps.registry.json，不動這個檔
   ========================================================= */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var CFG = window.BAILAN_CONFIG || {};

  var state = {
    registry: null,
    apps: [],
    filter: 'all',
    query: '',
    user: null,
    profile: null
  };

  /* ---------------------------------------------------------
     1. Registry 載入
     --------------------------------------------------------- */
  function loadRegistry() {
    return fetch('./apps.registry.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('registry_http_' + r.status);
        return r.json();
      })
      .then(function (data) {
        state.registry = data;
        state.apps = data.apps || [];
        renderQuickLinks(data.quickLinks || []);
        renderFilters();
        renderCards();
        renderMemberStrip();
        return data;
      })
      .catch(function (err) {
        console.error('[BAILAN HUB] registry 載入失敗：', err);
        var g = $('hubGrid');
        if (g) {
          g.innerHTML = '<div class="hub-empty" style="grid-column:1/-1">' +
            '<span class="hub-empty-ic">⚠️</span>' +
            '<p>產品清單載入失敗，請稍後再試</p></div>';
        }
        throw err;
      });
  }

  /* ---------------------------------------------------------
     2. 快速連結
     --------------------------------------------------------- */
  function renderQuickLinks(links) {
    var box = $('hubQuick');
    if (!box) return;
    box.innerHTML = '';
    links.forEach(function (l) {
      var a = document.createElement('a');
      a.href = l.url;
      a.innerHTML = '<span aria-hidden="true">' + (l.icon || '') + '</span>' + escapeHtml(l.label);
      box.appendChild(a);
    });
  }

  /* ---------------------------------------------------------
     3. 分類篩選
     --------------------------------------------------------- */
  function renderFilters() {
    var box = $('hubFilters');
    if (!box) return;
    box.innerHTML = '';

    var cats = [{ key: 'all', label: '全部' }];
    var seen = {};
    state.apps.forEach(function (a) {
      if (a.category && !seen[a.category]) {
        seen[a.category] = true;
        cats.push({ key: a.category, label: categoryLabel(a.category) });
      }
    });

    cats.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'hub-filter' + (state.filter === c.key ? ' active' : '');
      b.textContent = c.label;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', state.filter === c.key ? 'true' : 'false');
      b.addEventListener('click', function () {
        state.filter = c.key;
        renderFilters();
        renderCards();
      });
      box.appendChild(b);
    });
  }

  var CATEGORY_LABELS = {
    core: '核心', storage: '儲存', knowledge: '知識',
    utility: '工具', commerce: '商城', ai: 'AI'
  };
  function categoryLabel(k) { return CATEGORY_LABELS[k] || k; }

  /* ---------------------------------------------------------
     4. 產品卡片
     --------------------------------------------------------- */
  function accentRGB(hex) {
    var h = (hex || '#4c7dff').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function renderCards() {
    var grid = $('hubGrid');
    if (!grid) return;
    grid.innerHTML = '';

    var q = state.query.trim().toLowerCase();
    var list = state.apps.filter(function (a) {
      if (state.filter !== 'all' && a.category !== state.filter) return false;
      if (!q) return true;
      var hay = (a.name + ' ' + a.tagline + ' ' + (a.desc || '') + ' ' +
        (a.features || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var empty = $('hubEmpty');
    if (empty) {
      empty.hidden = list.length > 0;
      if (!list.length && q) {
        var t = $('hubEmptyTerm');
        if (t) t.textContent = state.query;
      }
    }

    list.forEach(function (a, i) {
      grid.appendChild(buildCard(a, i));
    });
    observeReveals();
  }

  function buildCard(app, index) {
    var card = document.createElement('a');
    card.className = 'hub-card hub-reveal';
    card.href = app.url || '#';
    card.style.setProperty('--accent-text', app.accent || '#4c7dff');

    var rgb = accentRGB(app.accent);
    card.style.setProperty('--accent-soft', 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',.15)');
    card.style.setProperty('--accent-line', 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',.3)');

    card.setAttribute('data-index', String(index));

    // 頂部：icon + 狀態
    var top = document.createElement('div');
    top.className = 'hub-card-top';

    var ic = document.createElement('div');
    ic.className = 'hub-card-ic';
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = app.icon || '◆';
    top.appendChild(ic);

    var badge = document.createElement('span');
    var live = app.status === 'live';
    badge.className = 'hub-card-badge' + (live ? ' live' : '');
    badge.textContent = live ? (app.statusLabel || '已啟用') : (app.statusLabel || '尚未開放');
    top.appendChild(badge);

    card.appendChild(top);

    // 名稱 + 定位
    var name = document.createElement('h3');
    name.className = 'hub-card-name';
    name.textContent = app.name || '';
    card.appendChild(name);

    var tag = document.createElement('p');
    tag.className = 'hub-card-tag';
    tag.textContent = app.tagline || '';
    card.appendChild(tag);

    // 說明
    var desc = document.createElement('p');
    desc.className = 'hub-card-desc';
    desc.textContent = app.desc || '';
    card.appendChild(desc);

    // 特色
    if (app.features && app.features.length) {
      var feats = document.createElement('div');
      feats.className = 'hub-card-feats';
      app.features.forEach(function (f) {
        var el = document.createElement('div');
        el.className = 'hub-feat';
        el.textContent = f;
        feats.appendChild(el);
      });
      card.appendChild(feats);
    }

    // 底部
    var foot = document.createElement('div');
    foot.className = 'hub-card-foot';

    var lock = document.createElement('span');
    lock.className = 'hub-card-lock';
    if (app.key === 'id') {
      // BAILAN ID 本身就是登入頁，無論是否登入都能進入
      lock.innerHTML = lockIcon(true) + (state.user ? '已登入' : '登入入口');
    } else if (app.requiresLogin) {
      lock.innerHTML = lockIcon() + '需要登入';
      if (!state.user) card.classList.add('locked');
    } else {
      lock.innerHTML = lockIcon(true) + '免登入可用';
    }
    foot.appendChild(lock);

    var go = document.createElement('span');
    go.className = 'hub-card-go';
    go.innerHTML = '開啟<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
    foot.appendChild(go);

    card.appendChild(foot);

    // 滑鼠位置光暈
    card.addEventListener('mousemove', function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });

    return card;
  }

  function lockIcon(open) {
    return open
      ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
      : '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  }

  /* ---------------------------------------------------------
     5. 會員權益 strip
     --------------------------------------------------------- */
  function renderMemberStrip() {
    var box = $('hubMemberStrip');
    if (!box) return;
    box.innerHTML = '';

    var svc = (state.profile && state.profile.services) || {};
    var items = state.apps.map(function (a) {
      var on = !!svc[a.key];
      var el = document.createElement('a');
      el.className = 'hub-ms';
      el.href = a.url || '#';
      el.innerHTML =
        '<span class="hub-ms-ic" aria-hidden="true">' + (a.icon || '◆') + '</span>' +
        '<span class="hub-ms-name">' + escapeHtml(a.name || '') + '</span>' +
        '<span class="hub-ms-state' + (on ? '' : ' off') + '">' + (on ? '已開通' : '未開通') + '</span>';
      return el;
    });
    items.forEach(function (el) { box.appendChild(el); });
  }

  /* ---------------------------------------------------------
     6. Supabase 登入狀態
     --------------------------------------------------------- */
  /* 動態載入 Supabase UMD SDK */
  function loadSupabaseLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
      sc.onload = function () { resolve(); };
      sc.onerror = function () { reject(new Error('Supabase SDK 載入失敗')); };
      document.head.appendChild(sc);
    });
  }

  function initSupabase() {
    var SUPA = CFG.supabase;
    if (!SUPA || !SUPA.url || !SUPA.publishableKey) {
      setStatus('未接後端 · 純展示模式');
      renderHeader();
      return Promise.resolve();
    }

    return loadSupabaseLib().catch(function () {
      setStatus('Supabase SDK 載入失敗 · 純展示模式');
      renderHeader();
      return null;
    }).then(function () {
      if (!window.supabase || !window.supabase.createClient) {
        setStatus('未載入 Supabase SDK · 純展示模式');
        renderHeader();
        return;
      }
      return readSession(SUPA);
    });
  }

  function readSession(SUPA) {
    var client = window.supabase.createClient(SUPA.url, SUPA.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true }
    });

    return client.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session && r.data.session.user) {
        state.user = r.data.session.user;
        return loadProfile(client, state.user.id).then(function () {
          renderHeader();
          renderCards();
          renderMemberStrip();
        });
      }
      renderHeader();
    }).catch(function (err) {
      console.warn('[BAILAN HUB] session 讀取失敗：', err);
      renderHeader();
    });
  }

  function loadProfile(client, uid) {
    return client.from('profiles').select('id,email,display_name,avatar_url,member_no,tier,services')
      .eq('id', uid).maybeSingle()
      .then(function (r) {
        if (r && r.error) { console.warn('[BAILAN HUB] profile 讀取失敗：', r.error.message); return; }
        if (r && r.data) state.profile = r.data;
      });
  }

  function renderHeader() {
    var u = $('hubUser'), login = $('hubLogin'), logout = $('hubLogout');
    var sec = $('hubMemberSection');

    if (state.user) {
      var name = (state.profile && (state.profile.display_name || state.profile.email)) ||
        state.user.email || '會員';
      $('hubName').textContent = name;
      $('hubTier').textContent = ((state.profile && state.profile.tier) || 'free').toUpperCase();

      var av = $('hubAvatar');
      av.textContent = name.charAt(0).toUpperCase();
      if (state.profile && state.profile.avatar_url) {
        var img = document.createElement('img');
        img.src = state.profile.avatar_url;
        img.alt = '';
        img.onerror = function () { av.textContent = name.charAt(0).toUpperCase(); };
        av.appendChild(img);
      }

      if (u) u.hidden = false;
      if (login) login.hidden = true;
      if (logout) {
        logout.hidden = false;
        logout.addEventListener('click', function () {
          var c = window.supabase && CFG.supabase && window.supabase.createClient(
            CFG.supabase.url, CFG.supabase.publishableKey, { auth: { persistSession: true } });
          if (c) c.auth.signOut().then(function () { location.reload(); });
        });
      }
      if (sec) sec.hidden = false;

      var ts = (state.profile && state.profile.updated_at) || new Date().toISOString();
      setStatus('已連線 Supabase · 最後同步 ' + fmtTime(ts));
    } else {
      if (u) u.hidden = true;
      if (login) login.hidden = false;
      if (logout) logout.hidden = true;
      if (sec) sec.hidden = true;
      setStatus('未登入 · 登入後解鎖專屬功能');
    }
  }

  function setStatus(text) {
    var box = $('hubStatus');
    var t = $('hubStatusText');
    if (t) t.textContent = text;
    if (box) box.hidden = false;
  }

  function fmtTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      var p = function (n) { return n < 10 ? '0' + n : '' + n; };
      return p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return '—'; }
  }

  /* ---------------------------------------------------------
     7. 搜尋 + 鍵盤
     --------------------------------------------------------- */
  function initSearch() {
    var input = $('hubSearch');
    if (!input) return;
    input.addEventListener('input', function () {
      state.query = input.value;
      renderCards();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement !== input) {
        e.preventDefault();
        input.focus();
      }
      if (e.key === 'Escape' && document.activeElement === input) {
        input.value = ''; state.query = ''; renderCards(); input.blur();
      }
    });

    var clear = $('hubClear');
    if (clear) {
      clear.addEventListener('click', function () {
        input.value = ''; state.query = ''; renderCards(); input.focus();
      });
    }
  }

  /* ---------------------------------------------------------
     8. 進場動畫 + 複製按鈕
     --------------------------------------------------------- */
  var revealIO = null;

  function initReveal() {
    if (!('IntersectionObserver' in window)) {
      revealAll();
      return;
    }
    if (!revealIO) {
      revealIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.style.transitionDelay =
              Math.min(parseInt(en.target.getAttribute('data-index') || '0', 10) * 45, 260) + 'ms';
            en.target.classList.add('in');
            revealIO.unobserve(en.target);
          }
        });
      }, { threshold: 0, rootMargin: '200px 0px 200px 0px' });
    }
    observeReveals();
  }

  /* 卡片重新渲染後重新掛載觀察器 */
  function observeReveals() {
    var cards = document.querySelectorAll('.hub-reveal:not(.in)');
    if (!revealIO) { revealAll(); return; }
    for (var i = 0; i < cards.length; i++) revealIO.observe(cards[i]);
  }

  function revealAll() {
    var all = document.querySelectorAll('.hub-reveal');
    for (var i = 0; i < all.length; i++) all[i].classList.add('in');
  }

  function initCopy() {
    var btn = $('hubCopy');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var sample = '{\n  "key": "newapp",\n  "name": "BAILAN 新產品",\n  "icon": "✨",\n  "url": "../apps/newapp/",\n  "tagline": "一句話定位",\n  "desc": "說明文字",\n  "status": "live",\n  "requiresLogin": true,\n  "accent": "#4c7dff"\n}';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(sample).then(function () {
          btn.textContent = '已複製';
          setTimeout(function () { btn.textContent = '複製'; }, 1600);
        });
      }
    });
  }

  /* ---------------------------------------------------------
     工具
     --------------------------------------------------------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------------------------------------------------------
     啟動
     --------------------------------------------------------- */
  function boot() {
    initSearch();
    initCopy();
    // 先建立 observer，讓後續 renderCards 能直接沿用
    initReveal();
    loadRegistry()
      .then(function () {
        return initSupabase();
      })
      .catch(function () { observeReveals(); })
      .then(function () {
        // 保險：1.2 秒後仍未顯示的直接顯示，避免觀察器漏觸
        setTimeout(function () {
          var pending = document.querySelectorAll('.hub-reveal:not(.in)');
          for (var i = 0; i < pending.length; i++) {
            pending[i].style.transitionDelay = '0ms';
            pending[i].classList.add('in');
          }
        }, 1200);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
