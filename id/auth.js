/* =========================================================
   BAILAN ID · 認證核心邏輯
   檔案：id/auth.js
   ---------------------------------------------------------
   設計原則
   1. 資料層抽象成單一 store 物件：雲端（Supabase）優先，
      本地 localStorage 快取備援。切換後端只改 store 內部，
      UI 完全不用重寫。
   2. 機器人驗證：前端只負責「顯示元件 + 取得 token」，
      token 送到後端做 siteverify。前端本地驗證僅供 UI 體驗。
   3. Passkey：前端只負責呼叫 WebAuthn API，真正驗證簽章
      必須在後端（Supabase Auth / Edge Function）。
   4. 沒有後端時，App 會明確進入「本機模式」並在畫面上告知。
   ========================================================= */

(function () {
  'use strict';

  var CFG = window.BAILAN_CONFIG || {};
  var SUPA = (CFG.supabase && CFG.supabase.url && CFG.supabase.publishableKey) ? CFG.supabase : null;
  var client = null;
  var supabaseLib = null;

  /* ------------------------------------------------------------
     0. 小工具
     ------------------------------------------------------------ */
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function toast(text, kind) {
    var t = $('toast');
    if (!t) return;
    t.textContent = text;
    t.className = 'toast show ' + (kind || '');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.className = 'toast'; }, 3600);
  }
  function setMsg(node, kind, text) {
    if (!node) return;
    node.className = 'msg show ' + kind;
    node.innerHTML = '';
    var icon = { ok: '✅', err: '❌', warn: '⚠️', info: 'ℹ️' }[kind] || 'ℹ️';
    node.appendChild(el('span', null, icon));
    node.appendChild(el('span', null, text));
  }
  function clearMsg(node) { if (node) node.className = 'msg'; }

  function setCaptchaStatus(boxId, statusId, kind, text) {
    var s = $(statusId);
    if (!s) return;
    if (!kind) { s.className = 'captcha-status'; s.innerHTML = ''; return; }
    s.className = 'captcha-status show ' + kind;
    s.innerHTML = '';
    var ic = { ok: '✓', err: '✕', info: 'ℹ' }[kind] || 'ℹ';
    s.appendChild(el('span', 'ic', ic));
    s.appendChild(el('span', null, text));
  }

  /* ------------------------------------------------------------
     1. 資料層（抽象層：換後端只改這裡）
     ------------------------------------------------------------ */
  var CACHE_KEY = 'bailan.id.cache.v1';
  var SESSION_KEY = 'bailan.id.session.v1';

  var store = {
    mode: 'local',                 // 'cloud' | 'local'
    profile: null,                 // { id, email, display_name, avatar_url, member_no, tier, services }
    passkeys: [],
    lastSync: null,

    /* --- 本地快取 --- */
    readCache: function () {
      try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); }
      catch (e) { return null; }
    },
    writeCache: function (data) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); }
      catch (e) { /* 隱私模式或配額滿：忽略 */ }
    },
    clearCache: function () {
      try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
    },

    /* --- 初始化：決定要用雲端還是本機 --- */
    init: function () {
      var cached = this.readCache();
      if (cached && cached.profile) {
        this.profile = cached.profile;
        this.passkeys = cached.passkeys || [];
        this.lastSync = cached.lastSync || null;
      }
      if (!SUPA) {
        this.mode = 'local';
        this.persist();
        return Promise.resolve('local');
      }
      var self = this;
      return this.loadSupabaseLib().then(function () {
        client = window.supabase.createClient(SUPA.url, SUPA.publishableKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        self.mode = 'cloud';
        return self.restoreSession();
      }).catch(function (err) {
        console.warn('[BAILAN] Supabase 載入失敗，降級本機模式：', err);
        self.mode = 'local';
        self.persist();
        return 'local';
      });
    },

    loadSupabaseLib: function () {
      if (window.supabase) { supabaseLib = window.supabase; return Promise.resolve(); }
      return new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
        s.onload = function () { supabaseLib = window.supabase; resolve(); };
        s.onerror = function () { reject(new Error('Supabase SDK 載入失敗')); };
        document.head.appendChild(s);
      });
    },

    /* --- 還原登入狀態 --- */
    restoreSession: function () {
      var self = this;
      if (!client) return Promise.resolve(null);
      return client.auth.getSession().then(function (r) {
        var sess = r && r.data && r.data.session;
        if (!sess) return null;
        return self.fetchProfile(sess.user).then(function (p) {
          self.profile = p;
          self.persist();
          return sess.user;
        });
      }).catch(function () { return null; });
    },

    /* --- 從雲端讀會員資料 --- */
    fetchProfile: function (user) {
      if (!client) return Promise.resolve(this.profile);
      var self = this;
      return client.from('profiles').select('*').eq('id', user.id).maybeSingle()
        .then(function (r) {
          if (r.error) throw r.error;
          var row = r.data;
          if (!row) {
            // 第一次登入 → 建立 profile
            row = self.buildProfile(user);
            return client.from('profiles').insert(row).select().single()
              .then(function (rr) { return rr.data || row; });
          }
          return row;
        })
        .then(function (row) {
          var svc = row.services;
          if (typeof svc === 'string') { try { svc = JSON.parse(svc); } catch (e) { svc = {}; } }
          return {
            id: row.id,
            email: row.email,
            display_name: row.display_name,
            avatar_url: row.avatar_url,
            member_no: row.member_no,
            tier: row.tier || 'free',
            services: svc || {},
            created_at: row.created_at,
            last_login_at: row.last_login_at
          };
        })
        .catch(function (err) {
          console.warn('[BAILAN] profiles 讀取失敗，改用本機資料：', err);
          return self.profile || self.buildProfile(user);
        });
    },

    buildProfile: function (user) {
      var m = CFG.member || {};
      var digits = m.memberNoDigits || 6;
      var no = (m.memberNoPrefix || 'BL-');
      var seed = (user && user.id ? user.id : String(Date.now())).replace(/[^0-9a-f]/gi, '');
      var num = 0;
      for (var i = 0; i < seed.length && i < 12; i++) num = (num * 31 + seed.charCodeAt(i)) % Math.pow(10, digits);
      no += String(num).padStart(digits, '0');
      var svc = {};
      (m.services || []).forEach(function (s) { svc[s.key] = !!s.enabled; });
      return {
        id: user.id,
        email: user.email,
        display_name: (user.user_metadata && user.user_metadata.display_name) || (user.email || '').split('@')[0],
        avatar_url: (user.user_metadata && user.user_metadata.avatar_url) || null,
        member_no: no,
        tier: m.defaultTier || 'free',
        services: svc,
        created_at: new Date().toISOString(),
        last_login_at: new Date().toISOString()
      };
    },

    persist: function () {
      this.writeCache({
        profile: this.profile,
        passkeys: this.passkeys,
        lastSync: this.lastSync,
        mode: this.mode
      });
    },

    /* --- 登入後同步 --- */
    syncAfterLogin: function (user) {
      var self = this;
      return this.fetchProfile(user).then(function (p) {
        self.profile = p;
        self.lastSync = new Date().toISOString();
        if (client) {
          // 寫回最後登入時間（RLS 允許本人更新）
          client.from('profiles').update({ last_login_at: self.lastSync }).eq('id', user.id)
            .then(function () {}).catch(function () {});
        }
        self.persist();
        return p;
      });
    },

    /* --- 更新會員資料 --- */
    updateProfile: function (patch) {
      var self = this;
      this.profile = Object.assign({}, this.profile, patch);
      this.persist();
      if (!client || !this.profile) return Promise.resolve(this.profile);
      return client.from('profiles').update({
        display_name: this.profile.display_name,
        avatar_url: this.profile.avatar_url
      }).eq('id', this.profile.id).select().single()
        .then(function (r) {
          if (r.error) throw r.error;
          return r.data;
        })
        .catch(function (err) {
          console.warn('[BAILAN] profiles 更新失敗（已保留本機）：', err);
          throw err;
        });
    },

    /* --- Passkey 清單（雲端模式由後端提供，這裡先做本機索引） --- */
    loadPasskeys: function () {
      var self = this;
      if (!client || !this.profile) return Promise.resolve(this.passkeys);
      return client.from('passkeys').select('id, name, created_at, last_used_at').eq('user_id', this.profile.id)
        .then(function (r) {
          if (r.error) throw r.error;
          self.passkeys = r.data || [];
          self.persist();
          return self.passkeys;
        })
        .catch(function () { return self.passkeys; });
    }
  };

  /* ------------------------------------------------------------
     2. 機器人驗證（CAPTCHA）
     ------------------------------------------------------------ */
   var captcha = {
    provider: (CFG.captcha && CFG.captcha.provider) || 'none',
    tokens: {},      // 用途 -> token
    widgetId: {},    // 用途 -> widget id
    ready: {},       // 用途 -> script loaded

    /* 依 provider 產生容器 HTML 與 script */
    render: function (scope, onSuccess) {
      var self = this;
      var body = $(scope.bodyId);
      if (!body) return;
      body.innerHTML = '';
      this.tokens[scope.key] = null;

      if (this.provider === 'turnstile') {
        this.loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', 'turnstile', function () {
          window.turnstile.render(body, {
            sitekey: CFG.captcha.turnstileSiteKey,
            theme: 'auto',
            callback: function (token) {
              self.tokens[scope.key] = token;
              setCaptchaStatus(scope.boxId, scope.statusId, 'ok', '驗證完成，可以送出。');
              if (onSuccess) onSuccess(token);
            },
            'expired-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證已過期，請重新完成。');
              onSuccess && onSuccess(null);
            },
            'error-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證發生錯誤，請重試。');
              onSuccess && onSuccess(null);
            }
          });
        });
      } else if (this.provider === 'recaptcha') {
        this.loadScript('https://www.google.com/recaptcha/api.js?render=explicit', 'recaptcha', function () {
          window.grecaptcha.render(body, {
            sitekey: CFG.captcha.recaptchaSiteKey,
            theme: 'dark',
            callback: function (token) {
              self.tokens[scope.key] = token;
              setCaptchaStatus(scope.boxId, scope.statusId, 'ok', '驗證完成，可以送出。');
              if (onSuccess) onSuccess(token);
            },
            'expired-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證已過期，請重新完成。');
              onSuccess && onSuccess(null);
            },
            'error-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證發生錯誤，請重試。');
              onSuccess && onSuccess(null);
            }
          });
        });
      } else {
        body.appendChild(el('p', 'small', '未設定機器人驗證服務（provider = none）。'));
        setCaptchaStatus(scope.boxId, scope.statusId, 'info', '開發模式：已略過機器人驗證。');
        this.tokens[scope.key] = 'dev-skip';
        if (onSuccess) onSuccess('dev-skip');
      }
    },

    loadScript: function (src, key, cb) {
      if (this.ready[key]) { cb(); return; }
      var s = document.createElement('script');
      s.src = src; s.async = true; s.defer = true;
      s.onload = function () { self_ready(); };
      function self_ready() { captcha.ready[key] = true; cb(); }
      s.onerror = function () {
        var box = document.querySelector('.captcha-box.loading');
        if (box) box.classList.remove('loading');
        setCaptchaStatus(scope_statusId, 'err', '無法載入機器人驗證元件，請檢查網路。');
      };
      document.head.appendChild(s);
    },

    has: function (key) { return !!this.tokens[key]; },
    token: function (key) { return this.tokens[key]; }
  };

  /* 上面 loadScript 的錯誤處理需要 scope 資訊，改寫成帶 scope 的版本 */
  captcha.loadScript = function (src, key, cb, scope) {
    if (this.ready[key]) { cb(); return; }
    var s = document.createElement('script');
    s.src = src; s.async = true; s.defer = true;
    s.onload = function () { captcha.ready[key] = true; cb(); };
    s.onerror = function () {
      if (scope) setCaptchaStatus(scope.boxId, scope.statusId, 'err', '無法載入機器人驗證元件，請檢查網路。');
    };
    document.head.appendChild(s);
  };
  var origRender = captcha.render;
  captcha.render = function (scope, onSuccess) {
    var self = this;
    var body = $(scope.bodyId);
    if (!body) return;
    body.innerHTML = '';
    this.tokens[scope.key] = null;
    var box = $(scope.boxId); if (box) box.classList.add('loading');

    function finish(cb) {
      if (box) box.classList.remove('loading');
      cb();
    }

    if (this.provider === 'turnstile') {
      this.loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', 'turnstile', function () {
        finish(function () {
          window.turnstile.render(body, {
            sitekey: CFG.captcha.turnstileSiteKey,
            theme: 'auto',
            callback: function (token) {
              self.tokens[scope.key] = token;
              setCaptchaStatus(scope.boxId, scope.statusId, 'ok', '驗證完成，可以送出。');
              if (onSuccess) onSuccess(token);
            },
            'expired-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證已過期，請重新完成。');
              if (onSuccess) onSuccess(null);
            },
            'error-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證發生錯誤，請重試。');
              if (onSuccess) onSuccess(null);
            }
          });
        });
      }, scope);
    } else if (this.provider === 'recaptcha') {
      this.loadScript('https://www.google.com/recaptcha/api.js?render=explicit', 'recaptcha', function () {
        finish(function () {
          window.grecaptcha.render(body, {
            sitekey: CFG.captcha.recaptchaSiteKey,
            theme: 'dark',
            callback: function (token) {
              self.tokens[scope.key] = token;
              setCaptchaStatus(scope.boxId, scope.statusId, 'ok', '驗證完成，可以送出。');
              if (onSuccess) onSuccess(token);
            },
            'expired-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證已過期，請重新完成。');
              if (onSuccess) onSuccess(null);
            },
            'error-callback': function () {
              self.tokens[scope.key] = null;
              setCaptchaStatus(scope.boxId, scope.statusId, 'err', '驗證發生錯誤，請重試。');
              if (onSuccess) onSuccess(null);
            }
          });
        });
      }, scope);
    } else {
      finish(function () {
        body.appendChild(el('p', 'small', '未設定機器人驗證服務（provider = none）。'));
        setCaptchaStatus(scope.boxId, scope.statusId, 'info', '開發模式：已略過機器人驗證。');
        self.tokens[scope.key] = 'dev-skip';
        if (onSuccess) onSuccess('dev-skip');
      });
    }
  };

  /* ------------------------------------------------------------
     3. Passkey（WebAuthn）前端流程
     ------------------------------------------------------------ */
  var pk = {
    supported: function () {
      return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
    },
    rpName: 'BAILAN ID',

    /* 產生隨機 challenge（真正的驗證仍需後端） */
    randomChallenge: function (len) {
      var b = new Uint8Array(len || 32);
      (window.crypto || window.msCrypto).getRandomValues(b);
      return b;
    },

    /* 把 ArrayBuffer 轉成 base64url */
    bufToB64: function (buf) {
      var bytes = new Uint8Array(buf);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    b64ToBuf: function (b64) {
      var s = b64.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      var bin = atob(s);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr.buffer;
    },

    /* --- 註冊 Passkey --- */
    register: function (name) {
      var self = this;
      if (!this.supported()) {
        return Promise.reject(new Error('此瀏覽器不支援 Passkey（WebAuthn）'));
      }
      if (!client) {
        return Promise.reject(new Error('需要登入且連上後端才能新增 Passkey'));
      }
      var label = name || (store.profile && store.profile.display_name) || '我的 Passkey';

      // 先向後端索取 challenge（由後端保管，前端不可自行產生）
      return self.backendRequest('passkey/register/challenge', {
        email: (store.profile && store.profile.email) || null
      }).then(function (data) {
        if (!data || !data.challenge) throw new Error('CHALLENGE_FAILED');
        var uid = (data.user && data.user.id) || (store.profile && store.profile.id) || '';
        // WebAuthn user.id 必須是 1~64 bytes 的 Buffer
        var userBytes = new Uint8Array(uid.length);
        for (var i = 0; i < uid.length; i++) userBytes[i] = uid.charCodeAt(i) & 0xff;

        return navigator.credentials.create({
          publicKey: {
            challenge: self.b64ToBuf(data.challenge),
            rp: data.rp || { name: self.rpName },
            user: {
              id: userBytes,
              name: (store.profile && store.profile.email) || 'bailan-user',
              displayName: label
            },
            pubKeyCredParams: data.pubKeyCredParams || [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 }
            ],
            authenticatorSelection: data.authenticatorSelection || {
              residentKey: 'preferred',
              userVerification: 'preferred'
            },
            timeout: data.timeout || 60000,
            attestation: 'none'
          }
        });
      }).then(function (cred) {
        var rp = cred.response;
        var payload = {
          id: cred.id,
          rawId: self.bufToB64(cred.rawId),
          type: cred.type,
          authenticatorAttachment: cred.authenticatorAttachment,
          credentialId: self.bufToB64(cred.rawId),
          clientDataJSON: self.bufToB64(rp.clientDataJSON),
          attestationObject: self.bufToB64(rp.attestationObject),
          transports: (cred.getTransports ? cred.getTransports() : []) || [],
          name: label
        };
        return self.backendRequest('passkey/register/verify', payload).then(function (res) {
          var item = {
            id: payload.id,
            name: payload.name,
            created_at: new Date().toISOString(),
            last_used_at: null,
            synced: !!(res && res.ok)
          };
          store.passkeys.unshift(item);
          store.persist();
          return item;
        });
      });
    },

    /* --- Passkey 登入 --- */
    login: function (email) {
      var self = this;
      if (!this.supported()) {
        return Promise.reject(new Error('此瀏覽器不支援 Passkey（WebAuthn）'));
      }
      // 流程：先向後端索取 challenge 與 allowCredentials
      return self.backendRequest('passkey/login/challenge', { email: email || null })
        .then(function (data) {
          var challengeB64 = data && data.challenge;
          var allow = (data && data.allowCredentials) || [];
          if (!challengeB64) {
            // 沒有後端時使用前端產生的 challenge（僅 demo，無法安全驗證）
            challengeB64 = self.bufToB64(self.randomChallenge(32));
          }
          return navigator.credentials.get({
            publicKey: {
              challenge: self.b64ToBuf(challengeB64),
              timeout: 60000,
              userVerification: 'preferred',
              allowCredentials: allow.map(function (c) {
                return { type: 'public-key', id: self.b64ToBuf(c.id) };
              })
            }
          }).then(function (cred) {
            var rp = cred.response;
            return self.sendToBackend('passkey/login/verify', {
              id: cred.id,
              rawId: self.bufToB64(cred.rawId),
              type: cred.type,
              response: {
                clientDataJSON: self.bufToB64(rp.clientDataJSON),
                authenticatorData: self.bufToB64(rp.authenticatorData),
                signature: self.bufToB64(rp.signature),
                userHandle: rp.userHandle ? self.bufToB64(rp.userHandle) : null
              }
            }, true);
          });
        });
    },

    /* --- 呼叫後端 Edge Function --- */
    backendRequest: function (fn, body) {
      if (!client) {
        return Promise.reject(new Error('CLOUD_MISSING'));
      }
      return client.functions.invoke(fn, { body: body || {} }).then(function (r) {
        var d = r && r.data;
        if (r && r.error) throw r.error;
        if (d && d.error) throw new Error(d.error);
        return d || {};
      });
    },

    /* --- 送出驗證資料給後端 --- */
    sendToBackend: function (fn, payload, isLogin) {
      if (!client) {
        // 沒有後端 → 明確標示限制
        console.warn('[BAILAN] 沒有後端，Passkey 資料僅保存在本機（無法安全驗證）。');
        if (isLogin) {
          return Promise.resolve({ ok: false, local: true });
        }
        return Promise.resolve({ ok: false, local: true });
      }
      var p = Object.assign({}, payload);
      // 附上機器人驗證 token（若有）
      var cap = captcha.token('login') || captcha.token('register');
      if (cap && cap !== 'dev-skip') p.bot_token = cap;
      return this.backendRequest(fn, p).then(function (res) {
        return Object.assign({ ok: true }, res || {});
      });
    }
  };

  /* ------------------------------------------------------------
     4. UI 流程
     ------------------------------------------------------------ */
  var state = { loggedIn: false, user: null };

  function switchTab(which) {
    var isReg = which === 'register';
    $('tabLogin').classList.toggle('active', !isReg);
    $('tabRegister').classList.toggle('active', isReg);
    $('tabLogin').setAttribute('aria-selected', String(!isReg));
    $('tabRegister').setAttribute('aria-selected', String(isReg));
    $('loginPanel').classList.toggle('hidden', isReg);
    $('registerPanel').classList.toggle('hidden', !isReg);
    $('forgotPanel').classList.add('hidden');
    $('scroll').scrollTop = 0;
  }

  function showMember() {
    $('guestView').classList.add('hidden');
    $('memberView').classList.remove('hidden');
    $('btnLogout').classList.remove('hidden');
    $('btnClearCache').classList.remove('hidden');
    $('topRight').textContent = 'BAILAN ID · 已登入';
    renderProfile();
    renderServices();
    renderPasskeys();
    updateSyncBar();
  }

  function showGuest() {
    $('guestView').classList.remove('hidden');
    $('memberView').classList.add('hidden');
    $('btnLogout').classList.add('hidden');
    $('btnClearCache').classList.add('hidden');
    $('topRight').textContent = '擺爛科技 · 統一會員';
  }

  function renderProfile() {
    var p = store.profile || {};
    $('pName').textContent = p.display_name || (p.email ? p.email.split('@')[0] : '使用者');
    $('pMail').textContent = p.email || '';
    $('pNo').textContent = p.member_no || 'BL-000000';
    var tierEl = $('pTier');
    tierEl.textContent = String(p.tier || 'free').toUpperCase();
    tierEl.className = 'tier ' + (p.tier === 'free' ? 'free' : '');
    var av = $('pAvatar');
    av.innerHTML = '';
    if (p.avatar_url) {
      var img = document.createElement('img');
      img.src = p.avatar_url; img.alt = '使用者頭像';
      img.onerror = function () { av.textContent = (p.display_name || 'B').charAt(0).toUpperCase(); };
      av.appendChild(img);
    } else {
      av.textContent = (p.display_name || p.email || 'B').charAt(0).toUpperCase();
    }
  }

  /* 各產品線子站對應路徑（相對 id/ 目錄） */
  var SERVICE_URLS = {
    id: '../hub/',
    cloud: '../apps/cloud/',
    know: '../apps/know/',
    tools: '../apps/tools/',
    store: '../apps/store/',
    ai: '../apps/ai/'
  };

  function renderServices() {
    var grid = $('svcGrid');
    grid.innerHTML = '';
    var svc = (store.profile && store.profile.services) || {};
    (CFG.member.services || []).forEach(function (s) {
      var on = !!svc[s.key];
      var url = SERVICE_URLS[s.key];
      var box = el('a', 'svc' + (on ? ' on' : ''));
      if (url) {
        box.href = url;
        box.setAttribute('aria-label', '前往 ' + s.name);
      }
      box.appendChild(el('div', 'svc-ic', s.icon));
      box.appendChild(el('div', 'svc-n', s.name));
      box.appendChild(el('div', 'svc-s', on ? '已啟用' : '尚未開放'));
      grid.appendChild(box);
    });
  }

  function renderPasskeys() {
    var list = $('pkList');
    list.innerHTML = '';
    var badge = $('pkStatusBadge');
    var items = store.passkeys || [];
    if (items.length) {
      badge.className = 'pk-badge';
      badge.textContent = '已註冊 ' + items.length + ' 組 Passkey';
    } else {
      badge.className = 'pk-badge none';
      badge.textContent = '尚未註冊 Passkey';
    }
    items.forEach(function (k) {
      var li = el('li', 'pk-item');
      (function(){ var d=el('div','pk-ic'); d.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.8 12.2 20 3m0 0h-5m5 0v5"/></svg>'; li.appendChild(d); })();
      var meta = el('div', 'pk-meta');
      meta.appendChild(el('div', 'pk-name', k.name || '我的 Passkey'));
      var d = k.created_at ? new Date(k.created_at).toLocaleDateString('zh-TW') : '';
      meta.appendChild(el('div', 'pk-sub', (d ? '建立於 ' + d + ' · ' : '') + (k.synced ? '已同步雲端' : '僅本機')));
      li.appendChild(meta);
      var del = el('button', 'pk-del', '刪除');
      del.type = 'button';
      del.addEventListener('click', function () {
        store.passkeys = store.passkeys.filter(function (x) { return x.id !== k.id; });
        store.persist();
        renderPasskeys();
        toast('已移除本機 Passkey 紀錄', 'ok');
      });
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function updateSyncBar() {
    var bar = $('syncBar');
    var txt = $('syncText');
    if (store.mode === 'cloud') {
      bar.className = 'sync cloud';
      txt.textContent = '已連線 Supabase 雲端 · ' +
        (store.lastSync ? '最後同步 ' + new Date(store.lastSync).toLocaleTimeString('zh-TW') : '等待同步');
    } else {
      bar.className = 'sync local';
      txt.textContent = '⚠️ 本機模式：資料只存在此瀏覽器，清除瀏覽資料會遺失';
    }
  }

  /* ---------- 送出驗證 token 到後端（siteverify 流程） ----------
     設計原則：
       1. 有 Edge Function → 走真正的 siteverify，secret 只在後端。
       2. Edge Function 尚未部署（404）或未設定 secret → 降級為
          「前端通過 + 明確警告」，而不是讓整個註冊/登入壞掉。
       3. 正式上線前務必部署 Edge Function，否則僅有 UX 效果、沒有安全性。
     ------------------------------------------------------------ */
  var captchaBackendState = 'unknown';   // 'ok' | 'missing' | 'unknown'

  function isFunctionMissing(err) {
    if (!err) return false;
    var m = ((err.message || '') + ' ' + (err.name || '') + ' ' + (err.status || '')).toString();
    if (/Failed to send a request to the Edge Function/i.test(m)) return true;
    if (/\b404\b/.test(m)) return true;
    if (/FunctionsFetchError|FunctionsRelayError/i.test(m)) return true;
    return false;
  }

  function verifyBotToken(token, action) {
    if (!token) return Promise.reject(new Error('請先完成機器人驗證'));
    if (token === 'dev-skip') return Promise.resolve({ ok: true, dev: true });
    if (!client) {
      console.warn('[BAILAN] 缺少後端，機器人驗證 token 無法安全驗證（僅示範流程）。');
      return Promise.resolve({ ok: true, localOnly: true });
    }
    return client.functions.invoke('captcha/verify', {
      body: { token: token, action: action }
    }).then(function (r) {
      if (r && r.error) throw r.error;
      var d = r.data || {};
      if (d.success !== true) throw new Error(d.message || '機器人驗證未通過');
      captchaBackendState = 'ok';
      return d;
    }).catch(function (err) {
      // 函式還沒部署 → 不擋使用者，但要講清楚
      if (isFunctionMissing(err)) {
        captchaBackendState = 'missing';
        console.warn('[BAILAN] captcha-verify Edge Function 尚未部署，機器人驗證僅為前端效果。');
        return { ok: true, degraded: true, reason: 'edge_function_missing' };
      }
      throw err;
    });
  }

  /* ---------- 註冊流程 ---------- */
  function doRegister(e) {
    e.preventDefault();
    var msg = $('registerMsg');
    clearMsg(msg);
    var email = $('regEmail').value.trim();
    var pw = $('regPassword').value;
    var name = $('regName').value.trim();
    if (!email || !pw) { setMsg(msg, 'err', '請填寫電子郵件與密碼'); return; }
    if (pw.length < 8) { setMsg(msg, 'err', '密碼至少需要 8 個字元'); return; }

    var token = captcha.token('register');
    if (!token) { setMsg(msg, 'err', '請先完成機器人驗證'); return; }

    var btn = $('btnRegister');
    btn.disabled = true; btn.textContent = '驗證中…';

    verifyBotToken(token, 'register').then(function (bot) {
      if (bot && bot.degraded) {
        setMsg(msg, 'warn', '⚠️ 機器人驗證後端尚未部署：本次僅完成前端驗證，無法真正阻擋自動化註冊。');
      }
      if (!client) {
        // 本機模式：建立本機 profile
        var fake = { id: 'local-' + Date.now(), email: email, user_metadata: { display_name: name } };
        store.profile = store.buildProfile(fake);
        store.mode = 'local';
        store.lastSync = new Date().toISOString();
        store.persist();
        state.loggedIn = true; state.user = fake;
        setMsg(msg, 'warn', '⚠️ 本機模式：帳號只存在於此瀏覽器，未寫入雲端。清除瀏覽資料會遺失。');
        showMember();
        toast('已在本機建立帳號（未同步雲端）', 'ok');
        return;
      }
      return client.auth.signUp({
        email: email,
        password: pw,
        options: { data: { display_name: name, avatar_url: null } }
      }).then(function (r) {
        if (r.error) throw r.error;
        if (r.data.session) {
          state.loggedIn = true; state.user = r.data.user;
          return store.syncAfterLogin(r.data.user).then(function () {
            setMsg(msg, 'ok', '註冊成功，歡迎加入 BAILAN！');
            showMember();
            toast('註冊成功', 'ok');
          });
        }
        // 需要 email 驗證
        setMsg(msg, 'info', '註冊成功！我們已寄出驗證信，請先完成 Email 驗證再登入。');
        toast('請查收驗證信', 'ok');
      });
    }).catch(function (err) {
      var m = (err && err.message) || '';
      if (/Failed to send a request to the Edge Function|FunctionsFetchError/i.test(m) && captchaBackendState === 'unknown') {
        // 極端情況：連 404 都沒拿到（網路層失敗），提示後端未就緒
        setMsg(msg, 'err', '後端服務無法連線。若你剛建立 Supabase 專案，請先執行 sql/001_schema.sql 並部署 Edge Functions。');
      } else {
        setMsg(msg, 'err', friendlyError(err));
      }
    }).then(function () {
      btn.disabled = false; btn.textContent = '建立帳號';
      // 重新整理 captcha 狀態（token 一次性）
      refreshCaptcha('register');
    });
  }

  /* ---------- 登入流程 ---------- */
  function doLogin(e) {
    e.preventDefault();
    var msg = $('loginMsg');
    clearMsg(msg);
    var email = $('loginEmail').value.trim();
    var pw = $('loginPassword').value;
    if (!email || !pw) { setMsg(msg, 'err', '請填寫電子郵件與密碼'); return; }

    var token = captcha.token('login');
    if (!token) { setMsg(msg, 'err', '請先完成機器人驗證'); return; }

    var btn = $('btnLogin');
    btn.disabled = true; btn.textContent = '驗證中…';

    verifyBotToken(token, 'login').then(function (bot) {
      if (bot && bot.degraded) {
        setMsg(msg, 'warn', '⚠️ 機器人驗證後端尚未部署：本次僅完成前端驗證。');
      }
      if (!client) {
        var cached = store.readCache();
        if (!cached || !cached.profile) throw new Error('本機模式：找不到本機帳號。請先註冊。');
        if (cached.profile.email !== email) throw new Error('本機模式：Email 不符。');
        state.loggedIn = true;
        state.user = { id: cached.profile.id, email: cached.profile.email };
        store.profile = cached.profile;
        showMember();
        setMsg(msg, 'ok', '已從本機快取登入。');
        toast('本機登入成功', 'ok');
        return;
      }
      return client.auth.signInWithPassword({ email: email, password: pw }).then(function (r) {
        if (r.error) throw r.error;
        state.loggedIn = true; state.user = r.data.user;
        return store.syncAfterLogin(r.data.user).then(function () {
          setMsg(msg, 'ok', '登入成功。');
          showMember();
          toast('歡迎回來', 'ok');
        });
      });
    }).catch(function (err) {
      setMsg(msg, 'err', friendlyError(err));
    }).then(function () {
      btn.disabled = false; btn.textContent = '登入';
      refreshCaptcha('login');
    });
  }

  /* ---------- Passkey 登入 ---------- */
  function doPasskeyLogin() {
    var msg = $('loginMsg');
    clearMsg(msg);
    if (!pk.supported()) {
      setMsg(msg, 'warn', '此瀏覽器不支援 Passkey。請改用密碼登入，或改用 iOS 16+ / Android 9+ 的瀏覽器。');
      return;
    }
    var email = $('loginEmail').value.trim() || null;
    var btn = $('btnPasskeyLogin');
    btn.disabled = true;
    var old = btn.innerHTML;
    btn.innerHTML = '<span aria-hidden="true">&#9203;</span> 等待系統驗證…';

    pk.login(email).then(function (res) {
      if (res && res.ok === false && res.local) {
        // 沒有後端：只能本機示範
        setMsg(msg, 'warn', '⚠️ 目前為本機模式：Passkey 介面已觸發，但簽章未經後端驗證，無法完成安全登入。');
        toast('本機示範模式', 'err');
        return;
      }
      if (res && res.ok) {
        setMsg(msg, 'ok', 'Passkey 驗證成功，登入中…');
        toast('Passkey 驗證成功', 'ok');
        // 後端回傳一次性 token_hash → 用它換 Supabase session
        var exchange = (client && res.token_hash)
          ? client.auth.verifyOtp({ type: 'magiclink', token_hash: res.token_hash })
          : Promise.resolve({ data: null, error: null });

        exchange.then(function (r) {
          if (r && r.error) throw r.error;
          var u = (r && r.data && r.data.user) || null;
          return store.syncAfterLogin(
            u || res.user || { id: res.user_id, email: res.email || email }
          );
        }).then(function () { showMember(); })
          .catch(function (err) {
            // 換 session 失敗時仍讓使用者看到已驗證狀態，但明確提示
            console.warn('[BAILAN] Passkey session 交換失敗：', err);
            setMsg(msg, 'warn', 'Passkey 驗證成功，但登入階段未完成，請改用密碼登入。');
            showMember();
          });
      }
    }).catch(function (err) {
      setMsg(msg, 'err', friendlyError(err));
    }).then(function () {
      btn.disabled = false;
      btn.innerHTML = old;
    });
  }

  /* ---------- Passkey 註冊 ---------- */
  function doAddPasskey() {
    if (!state.loggedIn) { toast('請先登入', 'err'); return; }
    if (!pk.supported()) {
      toast('此瀏覽器不支援 Passkey', 'err');
      return;
    }
    var name = window.prompt('為這組 Passkey 取個名字（例如：iPhone、MacBook）', defaultPasskeyName());
    if (name === null) return;
    var btn = $('btnAddPasskey');
    var old = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spin-inline"></span> 等待系統驗證…';

    pk.register(name.trim()).then(function (item) {
      renderPasskeys();
      toast(item && item.synced ? 'Passkey 已註冊並同步雲端' : 'Passkey 已註冊（僅本機）', 'ok');
    }).catch(function (err) {
      toast(friendlyError(err), 'err');
    }).then(function () {
      btn.disabled = false; btn.innerHTML = old;
    });
  }

  function defaultPasskeyName() {
    var ua = navigator.userAgent;
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/Macintosh/i.test(ua)) return 'Mac';
    if (/Android/i.test(ua)) return 'Android 裝置';
    if (/Windows/i.test(ua)) return 'Windows 電腦';
    return '這台裝置';
  }

  /* ---------- 忘記密碼 ---------- */
  function doForgot(e) {
    e.preventDefault();
    var msg = $('forgotMsg');
    clearMsg(msg);
    var email = $('forgotEmail').value.trim();
    if (!email) { setMsg(msg, 'err', '請填寫電子郵件'); return; }
    var token = captcha.token('forgot');
    if (!token) { setMsg(msg, 'err', '請先完成機器人驗證'); return; }
    var btn = $('btnForgot');
    btn.disabled = true; btn.textContent = '送出中…';

    verifyBotToken(token, 'forgot').then(function () {
      if (!client) {
        setMsg(msg, 'warn', '⚠️ 本機模式：無法寄出重設信。');
        return;
      }
      return client.auth.resetPasswordForEmail(email, {
        redirectTo: location.origin + location.pathname
      }).then(function (r) {
        if (r.error) throw r.error;
        setMsg(msg, 'ok', '重設信已寄出，請查收信箱。');
        toast('已寄出重設信', 'ok');
      });
    }).catch(function (err) {
      setMsg(msg, 'err', friendlyError(err));
    }).then(function () {
      btn.disabled = false; btn.textContent = '寄出重設信';
      refreshCaptcha('forgot');
    });
  }

  /* ---------- 錯誤訊息轉換 ---------- */
  function friendlyError(err) {
    var msg = (err && err.message) || String(err);
    if (/Invalid login credentials/i.test(msg)) return 'Email 或密碼錯誤。';
    if (/User already registered/i.test(msg)) return '此 Email 已經註冊過了，請直接登入。';
    if (/Password should be/i.test(msg)) return '密碼強度不足，請至少 8 個字元。';
    if (/Email not confirmed/i.test(msg)) return '請先完成 Email 驗證。';
    if (/over_email_send_rate_limit|email rate limit exceeded/i.test(msg))
      return '驗證信寄送已達上限（Supabase 免費方案每小時約 2~4 封）。請等 1 小時，或到 Supabase → Authentication → Providers → Email 關閉「Confirm email」後再試。';
    if (/over_request_rate_limit/i.test(msg)) return '請求過於頻繁，請等 1~2 分鐘再試。';
    if (/rate limit|too many/i.test(msg)) return '嘗試次數過多，請稍後再試。';
    if (/CLOUD_MISSING/.test(msg)) return '尚未串接雲端後端，目前為本機模式。';
    if (/NotAllowedError/.test(msg)) return '已取消或未在時限內完成驗證。';
    if (/InvalidStateError/.test(msg)) return '此 Passkey 已存在於本裝置。';
    if (/NotSupportedError/.test(msg)) return '此瀏覽器不支援 Passkey，請改用密碼登入。';
    if (/AbortError/.test(msg)) return '操作已中止。';
    if (/Failed to send a request to the Edge Function|FunctionsFetchError/i.test(msg))
      return '後端服務尚未部署或暫時無法連線，請稍後再試（詳見 README 的 Edge Function 部署章節）。';
    if (/email_address_invalid/i.test(msg)) return '此 Email 格式不被接受，請換一個信箱。';
    if (/signup is disabled/i.test(msg)) return '此專案已關閉註冊功能，請到 Supabase → Authentication → Providers 開啟 Email 註冊。';
    return msg;
  }

  /* ---------- CAPTCHA 重新整理 ---------- */
  function refreshCaptcha(scopeKey) {
    var map = {
      login:    { key: 'login',    boxId: 'captchaLogin',    bodyId: 'captchaLoginBody',    statusId: 'captchaLoginStatus' },
      register: { key: 'register', boxId: 'captchaRegister', bodyId: 'captchaRegisterBody', statusId: 'captchaRegisterStatus' },
      forgot:   { key: 'forgot',   boxId: 'captchaForgot',   bodyId: 'captchaForgotBody',   statusId: 'captchaForgotStatus' }
    };
    var s = map[scopeKey];
    if (!s) return;
    // 綁定按鈕啟用狀態
    var btn = { login: 'btnLogin', register: 'btnRegister', forgot: 'btnForgot' }[scopeKey];
    var b = $(btn);
    if (b) b.disabled = true;
    setCaptchaStatus(s.boxId, s.statusId, null);
    captcha.render(s, function (token) {
      if (b) b.disabled = !token;
    });
  }

  /* ------------------------------------------------------------
     5. 事件綁定與啟動
     ------------------------------------------------------------ */
  function bind() {
    $('tabLogin').addEventListener('click', function () { switchTab('login'); });
    $('tabRegister').addEventListener('click', function () { switchTab('register'); });
    $('linkForgot').addEventListener('click', function (e) {
      e.preventDefault();
      $('loginPanel').classList.add('hidden');
      $('forgotPanel').classList.remove('hidden');
      $('scroll').scrollTop = 0;
      refreshCaptcha('forgot');
    });
    $('btnForgotBack').addEventListener('click', function () {
      $('forgotPanel').classList.add('hidden');
      $('loginPanel').classList.remove('hidden');
    });

    $('loginForm').addEventListener('submit', doLogin);
    $('registerForm').addEventListener('submit', doRegister);
    $('forgotForm').addEventListener('submit', doForgot);
    $('btnPasskeyLogin').addEventListener('click', doPasskeyLogin);
    $('btnAddPasskey').addEventListener('click', doAddPasskey);

    // 密碼顯示切換
    document.querySelectorAll('.pw-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = $(btn.getAttribute('data-target'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? '隱藏' : '顯示';
      });
    });

    // 登出
    $('btnLogout').addEventListener('click', function () {
      var done = function () {
        state.loggedIn = false; state.user = null;
        store.profile = null; store.passkeys = []; store.persist();
        showGuest();
        toast('已登出', 'ok');
      };
      if (client) client.auth.signOut().then(done).catch(done);
      else done();
    });

    // 清除本機資料
    $('btnClearCache').addEventListener('click', function () {
      if (!window.confirm('確定要清除此瀏覽器內的 BAILAN ID 本機資料嗎？')) return;
      store.clearCache();
      try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
      toast('已清除本機資料', 'ok');
      location.reload();
    });

    // 回到官網
    $('btnBackHome').addEventListener('click', function () {
      location.href = '../index.html';
    });

    // 重新整理
    $('btnRefresh').addEventListener('click', function () { location.reload(); });

    // 會員資料儲存
    $('profileForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var patch = {
        display_name: $('pfName').value.trim(),
        avatar_url: $('pfAvatar').value.trim() || null
      };
      store.updateProfile(patch).then(function () {
        renderProfile();
        toast('已更新', 'ok');
      }).catch(function (err) {
        toast(friendlyError(err), 'err');
      });
    });
  }

  function start() {
    bind();

    // Passkey 支援偵測
    if (pk.supported()) {
      $('pkBadge').hidden = false;
    } else {
      $('btnPasskeyLogin').disabled = true;
      $('btnPasskeyLogin').innerHTML = '<span aria-hidden="true">🔒</span> 此瀏覽器不支援 Passkey';
      $('btnAddPasskey').disabled = true;
    }

    // 初始化資料層
    store.init().then(function () {
      // 若有登入狀態 → 顯示會員面板
      if (store.mode === 'cloud' && client) {
        client.auth.getSession().then(function (r) {
          var sess = r && r.data && r.data.session;
          if (sess) {
            state.loggedIn = true; state.user = sess.user;
            return store.syncAfterLogin(sess.user).then(function () {
              showMember();
              return store.loadPasskeys();
            }).then(function () { renderPasskeys(); });
          }
          showGuest();
        }).catch(function () { showGuest(); });
      } else if (store.profile) {
        // 本機模式：直接以本機 profile 進入會員面板
        state.loggedIn = true;
        state.user = { id: store.profile.id, email: store.profile.email };
        showMember();
      } else {
        showGuest();
      }

      // 渲染 CAPTCHA
      refreshCaptcha('login');
      refreshCaptcha('register');
      updateSyncBar();

      // 離線 / 恢復連線自動同步
      window.addEventListener('online', function () {
        if (store.mode !== 'cloud' || !client) return;
        toast('已恢復連線，正在同步…', 'ok');
        client.auth.getSession().then(function (r) {
          var sess = r && r.data && r.data.session;
          if (!sess) return;
          return store.syncAfterLogin(sess.user).then(function () {
            renderProfile(); renderServices(); updateSyncBar();
            toast('同步完成', 'ok');
          });
        }).catch(function () {});
      });
      window.addEventListener('offline', function () {
        toast('已離線，仍可讀取本機快取', 'err');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  // 暴露給 console 方便除錯
  window.BAILAN = { store: store, captcha: captcha, pk: pk, config: CFG };
})();
