/* =========================================================
   BAILAN · 子站共用資料層（apps/data.js）
   ---------------------------------------------------------
   提供：
     - BAILAN_API.session()      目前登入者（Supabase session）
     - BAILAN_API.user()         user_id / email / profile
     - BAILAN_API.tier()         會員等級（free / pro / vip）
     - BAILAN_API.rest(path)     直接查詢 REST API（受 RLS 保護）
     - BAILAN_API.fn(route, body)呼叫 Edge Function apps-api
     - BAILAN_API.onAuth(cb)     登入狀態變化訂閱
   所有資料都在登入後以 user_id 隔離；未登入時 function 會丟出
   CLOUD_MISSING / NEEDS_LOGIN，由各子站自行呈現。
   ========================================================= */

(function (global) {
  'use strict';

  var CFG = global.BAILAN_CONFIG || {};
  var SUPA = (CFG.supabase && CFG.supabase.url && CFG.supabase.publishableKey) ? CFG.supabase : null;

  var client = null;
  var readyPromise = null;

  function loadSdk() {
    if (global.supabase && global.supabase.createClient) return Promise.resolve(global.supabase);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
      s.onload = function () { resolve(global.supabase); };
      s.onerror = function () { reject(new Error('Supabase SDK 載入失敗')); };
      document.head.appendChild(s);
    });
  }

  function getClient() {
    if (client) return Promise.resolve(client);
    if (!SUPA) return Promise.reject(new Error('CLOUD_MISSING'));
    if (!readyPromise) {
      readyPromise = loadSdk().then(function (sdk) {
        client = sdk.createClient(SUPA.url, SUPA.publishableKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            /* 與 id/auth.js、app/app.js 共用同一個 storageKey，
               登入狀態才能跨站即時同步。 */
            storageKey: 'bailan.supabase.auth'
          },
        });
        return client;
      });
    }
    return readyPromise;
  }

  function session() {
    return getClient().then(function (c) { return c.auth.getSession(); })
      .then(function (r) { return r?.data?.session || null; })
      .catch(function () { return null; });
  }

  function user() {
    return session().then(function (s) {
      if (!s) return null;
      return s.user;
    });
  }

  function profile() {
    return user().then(function (u) {
      if (!u) return null;
      return getClient().then(function (c) {
        return c.from('profiles').select('*').eq('id', u.id).maybeSingle();
      }).then(function (r) {
        if (r?.data) return r.data;
        // 沒有 profile 就建立一筆
        return getClient().then(function (c) {
          var row = {
            id: u.id,
            email: u.email,
            display_name: (u.user_metadata && u.user_metadata.display_name) || (u.email || '').split('@')[0],
            tier: 'free',
          };
          return c.from('profiles').insert(row).select().single();
        }).then(function (r2) { return r2?.data || row; });
      }).catch(function () {
        return { id: u.id, email: u.email, display_name: (u.email || '').split('@')[0], tier: 'free' };
      });
    });
  }

  function tier() {
    return profile().then(function (p) { return (p && p.tier) || 'free'; });
  }

  /* ---------- 直接 REST 查詢（RLS 保護） ---------- */
  function rest(pathAndQuery) {
    return session().then(function (s) {
      if (!s) throw new Error('NEEDS_LOGIN');
      var h = {
        apikey: SUPA.publishableKey,
        Authorization: 'Bearer ' + s.access_token,
        'Content-Type': 'application/json',
      };
      return fetch(SUPA.url + '/rest/v1/' + pathAndQuery, { headers: h })
        .then(function (r) {
          if (!r.ok) return r.text().then(function (t) { throw new Error('rest_' + r.status + ': ' + t.slice(0, 200)); });
          return r.json();
        });
    });
  }

  /* ---------- 呼叫 Edge Function ---------- */
  function fn(route, body) {
    return session().then(function (s) {
      if (!s) throw new Error('NEEDS_LOGIN');
      var h = {
        apikey: SUPA.publishableKey,
        Authorization: 'Bearer ' + s.access_token,
        'Content-Type': 'application/json',
      };
      return fetch(SUPA.url + '/functions/v1/apps-api/' + route, {
        method: 'POST',
        headers: h,
        body: JSON.stringify(body || {}),
      }).then(function (r) {
        return r.text().then(function (txt) {
          var d;
          try { d = txt ? JSON.parse(txt) : {}; } catch (e) { d = { error: 'bad_json', raw: txt.slice(0, 200) }; }
          if (!r.ok) {
            var err = new Error(d.error || ('http_' + r.status));
            err.code = d.error;
            err.detail = d.detail;
            err.status = r.status;
            throw err;
          }
          return d;
        });
      });
    });
  }

  /* ---------- 登入狀態訂閱 ---------- */
  var authListeners = [];
  var bound = false;

  function bindAuth() {
    if (bound) return Promise.resolve();
    bound = true;
    return getClient().then(function (c) {
      c.auth.onAuthStateChange(function (event, sess) {
        authListeners.forEach(function (fn) {
          try { fn(sess ? sess.user : null, event); } catch (e) { console.error(e); }
        });
      });
    }).catch(function () {});
  }

  function onAuth(cb) {
    authListeners.push(cb);
    bindAuth();
  }

  global.BAILAN_API = {
    config: CFG,
    supabase: SUPA,
    session: session,
    user: user,
    profile: profile,
    tier: tier,
    rest: rest,
    fn: fn,
    onAuth: onAuth,
    ready: function () { return getClient().catch(function () { return null; }); },
  };
})(window);
