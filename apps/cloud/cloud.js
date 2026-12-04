/* =========================================================
   BAILAN CLOUD · 檔案管理工作區
   檔案：apps/cloud/cloud.js
   ---------------------------------------------------------
   功能：上傳（含拖放）/ 下載 / 刪除 / 新建資料夾 / 搜尋 / 配額
   資料來源：Supabase Storage + cloud_files（RLS 以 user_id 隔離）
   未登入時保留行銷頁（#clGuest），登入後切換為工作區（#clApp）
   ========================================================= */

(function () {
  'use strict';
  var API = window.BAILAN_API;
  var I18N = window.BAILAN_I18N;
  var t = function (k) { return I18N ? I18N.t(k) : k; };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------- 雙語字典 ---------- */
  var D = {
    myFiles:    { zh: '我的檔案', en: 'My files' },
    empty:      { zh: '這個資料夾還是空的。上傳第一個檔案開始使用。', en: 'This folder is empty. Upload your first file to get started.' },
    emptySearch:{ zh: '沒有符合「{0}」的檔案。', en: 'No files match “{0}”.' },
    needLogin:  { zh: '請先登入 BAILAN ID 才能使用雲端儲存。', en: 'Sign in to BAILAN ID to use cloud storage.' },
    uploading:  { zh: '上傳中…', en: 'Uploading…' },
    upProgress: { zh: '上傳中 {0}/{1}：{2}', en: 'Uploading {0}/{1}: {2}' },
    search:     { zh: '搜尋檔案', en: 'Search files' },
    root:       { zh: '根目錄', en: 'Root' },
    download:   { zh: '下載', en: 'Download' },
    del:        { zh: '刪除', en: 'Delete' },
    open:       { zh: '開啟', en: 'Open' },
    tier:       { zh: '等級', en: 'Tier' },
    files:      { zh: '個項目', en: 'items' },
    folder:     { zh: '資料夾', en: 'Folder' },
    confirmDel: { zh: '確定刪除「{0}」？此動作無法復原。', en: 'Delete “{0}”? This cannot be undone.' },
    folderName: { zh: '資料夾名稱', en: 'Folder name' },
    okFolder:   { zh: '已建立資料夾「{0}」', en: 'Folder “{0}” created' },
    folderExists:{ zh: '「{0}」已存在。', en: '“{0}” already exists.' },
    errQuota:   { zh: '空間不足，請先刪除部分檔案或升級方案。', en: 'Not enough space — delete some files or upgrade your plan.' },
    errLogin:   { zh: '登入狀態已失效，請重新登入。', en: 'Your session expired — please sign in again.' },
    errNoBackend:{ zh: '後端尚未部署 apps-api Edge Function。', en: 'The apps-api Edge Function is not deployed yet.' },
    okUpload:   { zh: '上傳完成', en: 'Upload complete' },
    okUploadN:  { zh: '已上傳 {0} 個檔案', en: 'Uploaded {0} files' },
    okDelete:   { zh: '已刪除', en: 'Deleted' },
    errDelete:  { zh: '刪除失敗，請稍後再試。', en: 'Delete failed — please try again.' },
    errUpload:  { zh: '上傳失敗：{0}', en: 'Upload failed: {0}' },
    errSign:    { zh: '無法取得下載連結。', en: 'Could not create a download link.' },
    noFiles:    { zh: '尚未選擇檔案。', en: 'No files selected.' },
    msgTry:     { zh: '（未登入或後端未部署時只會顯示空清單）', en: '(Only an empty list is shown when signed out or before the backend is deployed)' },
  };
  function T(k, a) {
    var d = D[k];
    var v = d ? ((I18N && I18N.lang === 'en') ? d.en : d.zh) : k;
    if (a === undefined) return v;
    if (Array.isArray(a)) {
      return v.replace(/\{(\d)\}/g, function (m, i) { return a[Number(i)] != null ? a[Number(i)] : ''; });
    }
    return v.replace(/\{0\}/g, a);
  }

  /* ---------- 狀態 ---------- */
  var state = {
    path: '',          // 目前資料夾，'' = 根目錄
    files: [],         // 目前資料夾的檔案 + 子資料夾
    quota: null,
    busy: false,
    signedIn: null,   // null = 尚未判定，避免首次呼叫被短路
    lastFocus: null,
  };

  /* ---------- 小工具 ---------- */
  function fmtSize(n) {
    n = Number(n || 0);
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }
  function fmtDate(s) {
    if (!s) return '';
    try {
      return new Date(s).toLocaleString(I18N && I18N.lang === 'en' ? 'en-US' : 'zh-TW', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit',
      });
    } catch (e) { return String(s).slice(0, 16).replace('T', ' '); }
  }
  function dirOf(p) { return p ? p.split('/').slice(0, -1).join('/') : ''; }
  function baseOf(p) { return p ? p.split('/').pop() : ''; }

  function setMsg(kind, text) {
    var m = $('clMsg');
    if (!m) return;
    m.className = 'cl-msg show ' + kind;
    m.textContent = text;
    if (kind !== 'info') {
      clearTimeout(setMsg._t);
      setMsg._t = setTimeout(function () { m.className = 'cl-msg'; }, 4200);
    }
  }
  function clearMsg() {
    var m = $('clMsg');
    if (m) m.className = 'cl-msg';
  }

  function iconSvg(kind) {
    if (kind === 'folder') {
      return '<svg viewBox="0 0 24 24"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2c.6 0 1.2.22 1.65.62L12 7h6.5A2.5 2.5 0 0 1 21 9.5v8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24"><path d="M14 3v5h5"/><path d="M19 8.5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8z"/></svg>';
  }

  /* ---------- 配額 ---------- */
  function loadQuota() {
    if (!API) return Promise.resolve();
    return API.fn('quota').then(function (q) {
      state.quota = q;
      paintQuota();
    }).catch(function (e) {
      state.quota = null;
      paintQuota();
      if (e && e.message === 'NEEDS_LOGIN') setSignedIn(false);
    });
  }

  function paintQuota() {
    var host = $('clQuota');
    if (!host) return;
    host.innerHTML = '';
    var q = state.quota;
    if (!q || !q.quota) return;

    var used = Number((q.used && q.used.cloud_bytes) || 0);
    var limit = Number(q.quota.cloud_mb || 0) * 1024 * 1024;
    var pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;

    var top = el('div', 'cl-quota-top');
    var tier = String(q.tier || 'free').toUpperCase();
    top.appendChild(el('span', 'cl-tier', T('tier') + ' ' + tier));
    top.appendChild(el('span', 'cl-quota-num', fmtSize(used) + ' / ' + fmtSize(limit)));
    host.appendChild(top);

    var bar = el('div', 'cl-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', pct.toFixed(0));
    var fill = el('div', 'cl-bar-fill' + (pct >= 95 ? ' full' : pct >= 80 ? ' warn' : ''));
    fill.style.width = Math.max(pct > 0 ? 1.5 : 0, pct).toFixed(1) + '%';
    bar.appendChild(fill);
    host.appendChild(bar);
  }

  /* ---------- 載入清單 ---------- */
  function fetchFiles() {
    if (!API) return Promise.resolve([]);
    // 一次取回全部（上限 1000），資料夾以前端由 path 推導，避免多餘查詢
    return API.rest('cloud_files?select=id,name,path,storage_path,mime,size,updated_at&order=name.asc&limit=1000')
      .then(function (rows) { return Array.isArray(rows) ? rows : []; });
  }

  function loadFiles() {
    if (!API) return Promise.resolve();
    return fetchFiles().then(function (rows) {
      state.files = rows;
      paint();
    }).catch(function (e) {
      state.files = [];
      if (e && e.message === 'NEEDS_LOGIN') { setSignedIn(false); return; }
      paint();
      var msg = (e && e.message) || '';
      if (/rest_404|rest_400|PGRST/.test(msg)) {
        setMsg('err', 'cloud_files 資料表尚未建立（請執行 sql/005_apps.sql 或 sql/ALL_in_one.sql）');
      } else if (msg) {
        setMsg('err', msg.slice(0, 120));
      }
    });
  }

  /* ---------- 依目前路徑組出顯示清單 ---------- */
  function viewRows() {
    var p = state.path;
    var prefix = p ? p + '/' : '';
    var folders = {};
    var files = [];

    state.files.forEach(function (f) {
      var full = f.path || f.name || '';
      // 只處理位於目前路徑底下的項目
      if (prefix && full.indexOf(prefix) !== 0) {
        // 相容：舊資料可能沒有 path 或用 name 當 path
        if (dirOf(full) !== p) return;
      }
      var rest = prefix ? full.slice(prefix.length) : full;
      if (!rest) return;
      var slash = rest.indexOf('/');
      if (slash !== -1) {
        var fname = rest.slice(0, slash);
        if (!folders[fname]) {
          folders[fname] = {
            __folder: true,
            name: fname,
            path: (prefix + fname),
            size: 0,
            count: 0,
            updated_at: f.updated_at,
          };
        }
        folders[fname].size += Number(f.size || 0);
        folders[fname].count += 1;
        if (f.updated_at && (!folders[fname].updated_at || f.updated_at > folders[fname].updated_at)) {
          folders[fname].updated_at = f.updated_at;
        }
      } else if (dirOf(full) === p) {
        files.push(f);
      }
    });

    var out = Object.keys(folders).sort(function (a, b) {
      return a.localeCompare(b, 'zh-Hant');
    }).map(function (k) { return folders[k]; });

    files.sort(function (a, b) {
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    });
    return out.concat(files);
  }

  /* ---------- 渲染 ---------- */
  function paintCrumbs() {
    var host = $('clCrumbs');
    if (!host) return;
    host.innerHTML = '';
    if (!state.path) { host.className = 'cl-crumbs'; return; }
    host.className = 'cl-crumbs show';

    var parts = state.path.split('/').filter(Boolean);
    var rootBtn = el('button', '', T('root'));
    rootBtn.type = 'button';
    rootBtn.addEventListener('click', function () { go(''); });
    host.appendChild(rootBtn);

    parts.forEach(function (seg, i) {
      host.appendChild(el('span', 'sep', '/'));
      var target = parts.slice(0, i + 1).join('/');
      if (i === parts.length - 1) {
        var cur = el('span', '', seg);
        cur.style.color = 'var(--text)';
        cur.style.fontWeight = '650';
        host.appendChild(cur);
      } else {
        var b = el('button', '', seg);
        b.type = 'button';
        b.addEventListener('click', function () { go(target); });
        host.appendChild(b);
      }
    });
  }

  function paint() {
    var list = $('clList');
    var body = $('clBody');
    var cnt = $('clCount');
    if (!list || !body) return;
    list.innerHTML = '';
    body.innerHTML = '';

    var q = (($('clSearch') && $('clSearch').value) || '').trim().toLowerCase();
    var rows = viewRows();
    if (q) {
      rows = rows.filter(function (r) {
        return String(r.name || '').toLowerCase().indexOf(q) !== -1;
      });
    }

    paintCrumbs();

    if (cnt) cnt.textContent = rows.length + ' ' + T('files');

    if (!rows.length) {
      var hint = q ? T('emptySearch', q) : T('empty');
      body.appendChild(el('div', 'cl-empty', hint));
      return;
    }

    rows.forEach(function (r) {
      list.appendChild(r.__folder ? folderRow(r) : fileRow(r));
    });
  }

  function folderRow(f) {
    var item = el('div', 'cl-item is-folder');
    item.tabIndex = 0;
    item.setAttribute('role', 'button');

    var ic = el('span', 'cl-ic folder');
    ic.innerHTML = iconSvg('folder');
    var meta = el('div', 'cl-meta');
    meta.appendChild(el('div', 'cl-name', f.name));
    meta.appendChild(el('div', 'cl-sub', f.count + ' ' + T('files') + ' · ' + fmtSize(f.size)));

    item.appendChild(ic);
    item.appendChild(meta);

    var acts = el('div', 'cl-acts');
    var open = el('button', 'tw-btn', T('open'));
    open.type = 'button';
    open.addEventListener('click', function (e) { e.stopPropagation(); go(f.path); });
    acts.appendChild(open);
    item.appendChild(acts);

    item.addEventListener('click', function () { go(f.path); });
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(f.path); }
    });
    return item;
  }

  function fileRow(f) {
    var item = el('div', 'cl-item');
    var ic = el('span', 'cl-ic');
    ic.innerHTML = iconSvg('file');
    var meta = el('div', 'cl-meta');
    meta.appendChild(el('div', 'cl-name', f.name || baseOf(f.path)));
    meta.appendChild(el('div', 'cl-sub',
      fmtSize(f.size) + (f.updated_at ? ' · ' + fmtDate(f.updated_at) : '')));
    item.appendChild(ic);
    item.appendChild(meta);

    var acts = el('div', 'cl-acts');
    var dl = el('button', 'tw-btn', T('download'));
    dl.type = 'button';
    dl.addEventListener('click', function () { download(f, dl); });
    acts.appendChild(dl);

    var del = el('button', 'tw-btn danger', T('del'));
    del.type = 'button';
    del.addEventListener('click', function () { remove(f, del); });
    acts.appendChild(del);

    item.appendChild(acts);
    return item;
  }

  /* ---------- 動作 ---------- */
  function go(path) {
    state.path = path || '';
    clearMsg();
    var s = $('clSearch');
    if (s) s.value = '';
    paint();
    var drop = $('clDrop');
    if (drop) drop.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function download(f, btn) {
    if (!API) return;
    if (btn) { btn.disabled = true; }
    API.fn('storage/sign', { storage_path: f.storage_path }).then(function (r) {
      if (r && r.url) {
        var a = document.createElement('a');
        a.href = r.url;
        a.rel = 'noopener';
        a.target = '_blank';
        a.download = f.name || '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        setMsg('err', T('errSign'));
      }
    }).catch(function () {
      setMsg('err', T('errSign'));
    }).then(function () {
      if (btn) btn.disabled = false;
    });
  }

  function remove(f, btn) {
    if (!API) return;
    if (!window.confirm(T('confirmDel', f.name || ''))) return;
    if (btn) btn.disabled = true;
    API.fn('storage/delete', { id: f.id }).then(function () {
      setMsg('ok', T('okDelete'));
      state.files = state.files.filter(function (x) { return x.id !== f.id; });
      paint();
      loadQuota();
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      if (e && e.message === 'NEEDS_LOGIN') { setSignedIn(false); return; }
      setMsg('err', T('errDelete'));
    });
  }

  /* 讀檔 → base64（不用 readAsBinaryString，相容性更好） */
  function readB64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || '');
        var i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : s);
      };
      fr.onerror = function () { reject(new Error('read_failed')); };
      fr.readAsDataURL(file);
    });
  }

  function upload(fileList) {
    if (!API) return;
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && f.size !== undefined;
    });
    if (!files.length) return;
    if (state.busy) { setMsg('warn', '上傳進行中，請稍候'); return; }

    var total = 0;
    files.forEach(function (f) { total += f.size; });
    if (state.quota && state.quota.remain &&
        total > Number(state.quota.remain.cloud_bytes || 0)) {
      setMsg('err', T('errQuota'));
      return;
    }

    state.busy = true;
    var done = 0;
    var failed = [];

    function step(i) {
      if (i >= files.length) return Promise.resolve();
      var file = files[i];
      setMsg('info', T('upProgress', [i + 1, files.length, file.name]));

      // 同名加上時間戳避免覆蓋
      var target = (state.path ? state.path + '/' : '') + file.name;

      return readB64(file).then(function (b64) {
        return API.fn('storage/upload', {
          path: target,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          content_b64: b64,
        });
      }).then(function () {
        done++;
      }).catch(function (e) {
        failed.push({ name: file.name, err: e });
        if (e && e.code === 'quota_exceeded') throw e;
        if (e && e.message === 'NEEDS_LOGIN') throw e;
      }).then(function () {
        return step(i + 1);
      });
    }

    step(0).then(function () {
      state.busy = false;
      if (!failed.length) {
        setMsg('ok', files.length === 1 ? T('okUpload') : T('okUploadN', files.length));
      } else if (done === 0) {
        setMsg('err', T('errUpload', (failed[0].err && failed[0].err.message) || ''));
      } else {
        setMsg('warn', done + '/' + files.length + ' 完成，' + failed.length + ' 個失敗');
      }
      return Promise.all([loadFiles(), loadQuota()]);
    }).catch(function (e) {
      state.busy = false;
      if (e && e.message === 'NEEDS_LOGIN') { setSignedIn(false); return; }
      if (e && e.code === 'quota_exceeded') { setMsg('err', T('errQuota')); return; }
      setMsg('err', T('errUpload', (e && e.message) || ''));
    });
  }

  function newFolder() {
    var name = window.prompt(T('folderName'), '');
    if (name == null) return;
    name = String(name).trim().replace(/[\/\\]/g, '_');
    if (!name) return;
    if (!API) return;

    var path = (state.path ? state.path + '/' : '') + name;
    if (exists(path)) { setMsg('warn', T('folderExists', name)); return; }

    setMsg('info', T('uploading'));
    // cloud_files 沒有「資料夾」型別，用 0 byte 的佔位檔建立一層 path
    API.fn('storage/upload', {
      path: path + '/.keep',
      name: '.keep',
      mime: 'application/x-directory',
      content_b64: '',
    }).then(function () {
      setMsg('ok', T('okFolder', name));
      return Promise.all([loadFiles(), loadQuota()]);
    }).catch(function (e) {
      if (e && e.message === 'NEEDS_LOGIN') { setSignedIn(false); return; }
      setMsg('err', T('errUpload', (e && e.message) || ''));
    });
  }

  function exists(path) {
    var prefix = path + '/';
    return state.files.some(function (f) {
      var full = f.path || f.name || '';
      return full === path || full.indexOf(prefix) === 0;
    });
  }

  /* ---------- 登入狀態切換 ---------- */
  var refreshTimer = null;
  function refresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      loadFiles();
      loadQuota();
    }, 60);
  }

  function setSignedIn(on) {
    on = !!on;
    if (state.signedIn === on) {
      if (on) refresh(); else renderGuest();
      return;
    }
    state.signedIn = on;
    var guest = $('clGuest');
    var app = $('clApp');
    var cta = $('clCta') || document.querySelector('.app-bar-cta');
    var note = $('appNoteText');

    if (guest) guest.hidden = on;
    if (app) app.hidden = !on;

    if (cta) {
      if (on) {
        // 已登入：頂列改成登出，直接呼叫 Supabase signOut
        cta.removeAttribute('data-i18n');
        cta.setAttribute('data-i18n-skip', '1');
        cta.setAttribute('href', '#');
        cta.textContent = t('common.logout');
        if (!cta.dataset.boundLogout) {
          cta.dataset.boundLogout = '1';
          cta.addEventListener('click', function (e) {
            e.preventDefault();
            signOut();
          });
        }
      } else {
        cta.setAttribute('data-i18n', 'common.login');
        cta.textContent = t('common.login');
        cta.setAttribute('href', '../../id/');
      }
    }
    if (note) {
      note.setAttribute('data-i18n', 'app.note');
      note.textContent = t('app.note');
    }

    if (on) {
      clearMsg();
      refresh();
      var who = $('clWho');
      if (who && API && API.profile) {
        API.profile().then(function (p) {
          if (!p) return;
          var bits = [p.display_name || p.email || ''];
          if (p.member_no) bits.push(p.member_no);
          who.textContent = bits.filter(Boolean).join(' · ');
        }).catch(function () {});
      }
    } else {
      state.files = [];
      state.quota = null;
      state.path = '';
      var s = $('clSearch');
      if (s) s.value = '';
      paintCrumbs();
      paint();
    }
  }

  function signOut() {
    if (!API || !API.ready) { setSignedIn(false); return; }
    API.ready().then(function (c) {
      if (c) return c.auth.signOut();
    }).catch(function () {}).then(function () {
      setSignedIn(false);
      setMsg('ok', t('common.logout'));
    });
  }

  function renderGuest() {
    var guest = $('clGuest');
    var app = $('clApp');
    if (guest) guest.hidden = false;
    if (app) app.hidden = true;
  }

  /* ---------- 啟動 ---------- */
  function bindUi() {
    var pick = $('clPick');
    var file = $('clFile');
    if (pick && file) {
      pick.addEventListener('click', function () { file.click(); });
      file.addEventListener('change', function () {
        upload(file.files);
        file.value = '';
      });
    }

    var nf = $('clNewFolder');
    if (nf) nf.addEventListener('click', newFolder);

    var search = $('clSearch');
    if (search) {
      search.placeholder = T('search');
      search.addEventListener('input', paint);
    }

    var drop = $('clDrop');
    if (drop) {
      var depth = 0;
      drop.addEventListener('dragenter', function (e) {
        e.preventDefault();
        depth++;
        drop.classList.add('drag');
      });
      drop.addEventListener('dragover', function (e) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });
      drop.addEventListener('dragleave', function () {
        depth = Math.max(0, depth - 1);
        if (!depth) drop.classList.remove('drag');
      });
      drop.addEventListener('drop', function (e) {
        e.preventDefault();
        depth = 0;
        drop.classList.remove('drag');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          upload(e.dataTransfer.files);
        }
      });
    }

    if (I18N) {
      I18N.onChange(function () {
        var s = $('clSearch');
        if (s) s.placeholder = T('search');
        paint();
        paintQuota();
        var cta = $('clCta') || document.querySelector('.app-bar-cta');
        if (cta && state.signedIn) cta.textContent = t('common.logout');
      });
    }
  }

  function boot() {
    bindUi();

    if (!API) {
      renderGuest();
      var note = $('appNoteText');
      if (note) note.textContent = T('errNoBackend');
      return;
    }

    // 先顯示行銷頁，確認 session 後再切換
    renderGuest();

    API.onAuth(function (u) { setSignedIn(!!u); });

    API.session().then(function (s) {
      setSignedIn(!!s);
    }).catch(function () { setSignedIn(false); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
