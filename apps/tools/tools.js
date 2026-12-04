/* =========================================================
   BAILAN TOOLS · 工具實作
   ---------------------------------------------------------
   設計原則：
     1. 免登入可用，所有運算在瀏覽器本機完成（不上傳任何資料）
     2. 每個工具都是獨立模組：render(container) → 回傳 DOM
     3. 語系切換時重新 render，文字由 assets/i18n.js 的字典驅動
   ========================================================= */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BAILAN_I18N;
  var t = function (key) { return I18N ? I18N.t(key) : key; };

  /* ---------- DOM 小工具 ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function mk(tag, cls, text) { return el(tag, cls, text); }

  function field(labelKey, node) {
    var wrap = el('div', 'tw-col');
    if (labelKey) {
      var l = el('label', 'tw-label');
      l.textContent = t(labelKey);
      wrap.appendChild(l);
    }
    wrap.appendChild(node);
    return wrap;
  }

  function textarea(placeholderKey, value, small) {
    var ta = el('textarea', 'tw-area' + (small ? ' small' : ''));
    ta.placeholder = t(placeholderKey);
    if (value) ta.value = value;
    ta.spellcheck = false;
    return ta;
  }

  function input(type, placeholderKey, value) {
    var i = el('input', 'tw-input');
    i.type = type;
    if (placeholderKey) i.placeholder = t(placeholderKey);
    if (value != null) i.value = value;
    return i;
  }

  function select(options, value) {
    var s = el('select', 'tw-input');
    options.forEach(function (o) {
      var op = el('option', null, o.label);
      op.value = o.value;
      if (o.value === value) op.selected = true;
      s.appendChild(op);
    });
    return s;
  }

  function button(labelKey, cls, onClick) {
    var b = el('button', 'tw-btn' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.textContent = t(labelKey);
    b.addEventListener('click', onClick);
    return b;
  }

  function statusBox() {
    var s = el('div', 'tw-status');
    return {
      node: s,
      ok: function (m) { s.className = 'tw-status show ok'; s.textContent = m; },
      err: function (m) { s.className = 'tw-status show err'; s.textContent = m; },
      info: function (m) { s.className = 'tw-status show info'; s.textContent = m; },
      hide: function () { s.className = 'tw-status'; }
    };
  }

  function copyBtn(onCopy) {
    var b = el('button', 'tw-btn ghost');
    b.type = 'button';
    var label = t('common.copy');
    b.textContent = label;
    b.addEventListener('click', function () {
      Promise.resolve(onCopy()).then(function () {
        b.textContent = t('common.copied');
        setTimeout(function () { b.textContent = label; }, 1400);
      });
    });
    return b;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    // fallback
    var ta = el('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return Promise.resolve();
  }

  function download(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = el('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ---------- 工具註冊表 ---------- */
  var TOOLS = [
    { key: 'json',    icon: 'tool_json',     title: 'tools.t_json',    desc: 'tools.t_json_d',  render: renderJson },
    { key: 'img',     icon: 'tool_image',    title: 'tools.t_img',     desc: 'tools.t_img_d',   render: renderImg },
    { key: 'qr',      icon: 'tool_qr',       title: 'tools.t_qr',      desc: 'tools.t_qr_d',    render: renderQr },
    { key: 'pwd',     icon: 'tool_password', title: 'tools.t_pwd',     desc: 'tools.t_pwd_d',   render: renderPwd },
    { key: 'hash',    icon: 'tool_hash',     title: 'tools.t_hash',    desc: 'tools.t_hash_d',  render: renderHash },
    { key: 'ts',      icon: 'tool_time',     title: 'tools.t_ts',      desc: 'tools.t_ts_d',    render: renderTs },
    { key: 'diff',    icon: 'tool_diff',     title: 'tools.t_diff',    desc: 'tools.t_diff_d',  render: renderDiff },
    { key: 'b64',     icon: 'tool_base64',   title: 'tools.t_b64',     desc: 'tools.t_b64_d',   render: renderB64 },
    { key: 'color',   icon: 'tool_color',    title: 'tools.t_color',   desc: 'tools.t_color_d', render: renderColor },
    { key: 'uuid',    icon: 'tool_uuid',     title: 'tools.t_uuid',    desc: 'tools.t_uuid_d',  render: renderUuid },
    { key: 'case',    icon: 'tool_case',     title: 'tools.t_case',    desc: 'tools.t_case_d',  render: renderCase }
  ];

  /* =========================================================
     1. JSON 格式化
     ========================================================= */
  function renderJson(root) {
    var ta = textarea('tools.placeholderJson', '{\n  "hello": "world",\n  "n": 42\n}');
    var out = textarea('tools.output', '');
    out.readOnly = true;
    var st = statusBox();

    var actions = el('div', 'tw-row');
    actions.appendChild(button('tools.format', 'primary', function () {
      var v = ta.value.trim();
      if (!v) { st.err(t('tools.invalid')); return; }
      try {
        var parsed = JSON.parse(v);
        out.value = JSON.stringify(parsed, null, 2);
        st.ok(t('tools.valid'));
      } catch (e) {
        st.err(t('tools.invalid') + ' — ' + e.message);
      }
    }));
    actions.appendChild(button('tools.minify', '', function () {
      var v = ta.value.trim();
      if (!v) { st.err(t('tools.invalid')); return; }
      try {
        out.value = JSON.stringify(JSON.parse(v));
        st.ok(t('tools.valid'));
      } catch (e) {
        st.err(t('tools.invalid') + ' — ' + e.message);
      }
    }));
    actions.appendChild(button('tools.validate', '', function () {
      var v = ta.value.trim();
      if (!v) { st.err(t('tools.invalid')); return; }
      try {
        JSON.parse(v);
        st.ok(t('tools.valid'));
        out.value = JSON.stringify(JSON.parse(v), null, 2);
      } catch (e) {
        st.err(t('tools.invalid') + ' — ' + e.message);
      }
    }));
    actions.appendChild(copyBtn(function () { return copyText(out.value); }));

    var grid = el('div', 'tw-grid2');
    grid.appendChild(field('tools.input', ta));
    grid.appendChild(field('tools.output', out));
    root.appendChild(actions);
    root.appendChild(st.node);
    root.appendChild(grid);
  }

  /* =========================================================
     2. 圖片壓縮
     ========================================================= */
  function renderImg(root) {
    var fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';

    var quality = input('number', null, 0.75);
    quality.min = '0.1'; quality.max = '1'; quality.step = '0.05';
    var maxW = input('number', null, 1600);
    maxW.min = '1'; maxW.step = '1';

    var opts = el('div', 'tw-inline');
    var qGroup = el('div', 'tw-inline');
    qGroup.appendChild(el('span', 'tw-label', t('tools.quality')));
    qGroup.appendChild(quality);
    var wGroup = el('div', 'tw-inline');
    wGroup.appendChild(el('span', 'tw-label', t('tools.maxSize')));
    wGroup.appendChild(maxW);
    opts.appendChild(qGroup);
    opts.appendChild(wGroup);

    var preview = el('div', 'tw-preview');
    var st = statusBox();
    var result = el('div', 'tw-row');

    function humanSize(n) {
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1024 / 1024).toFixed(2) + ' MB';
    }

    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      preview.innerHTML = '';
      result.innerHTML = '';
      st.hide();
      if (!f) return;

      var origUrl = URL.createObjectURL(f);
      var img = el('img');
      img.src = origUrl;
      var figOrig = el('figure');
      figOrig.appendChild(img);
      figOrig.appendChild(el('figcaption', null, t('tools.before') + ' · ' + humanSize(f.size)));
      preview.appendChild(figOrig);

      img.onload = function () {
        var q = Math.min(1, Math.max(0.1, parseFloat(quality.value) || 0.75));
        var mw = Math.max(1, parseInt(maxW.value, 10) || 1600);
        var scale = Math.min(1, mw / img.naturalWidth);
        var w = Math.max(1, Math.round(img.naturalWidth * scale));
        var h = Math.max(1, Math.round(img.naturalHeight * scale));

        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        canvas.toBlob(function (blob) {
          if (!blob) { st.err('壓縮失敗'); return; }
          var outUrl = URL.createObjectURL(blob);
          var img2 = el('img');
          img2.src = outUrl;
          var fig2 = el('figure');
          fig2.appendChild(img2);
          fig2.appendChild(el('figcaption', null, t('tools.after') + ' · ' + humanSize(blob.size)));
          preview.appendChild(fig2);

          var saved = f.size > 0 ? Math.round((1 - blob.size / f.size) * 100) : 0;
          st.ok(t('tools.after') + ' ' + humanSize(blob.size) + ' · ' + t('tools.saved') + ' ' + saved + '%');

          var dl = el('a', 'tw-dl', t('tools.download'));
          dl.href = outUrl;
          dl.download = f.name.replace(/\.[^.]+$/, '') + '-compressed.' + (f.type === 'image/png' ? 'png' : 'jpg');
          result.appendChild(dl);
        }, 'image/jpeg', q);
      };
      img.onerror = function () { st.err('無法讀取此圖片'); };
    });

    var fw = el('div', 'tw-file');
    fw.appendChild(fileInput);
    root.appendChild(fw);
    root.appendChild(opts);
    root.appendChild(st.node);
    root.appendChild(preview);
    root.appendChild(result);
    root.appendChild(el('p', 'tw-hint', t('tools.privacy')));
  }

  /* =========================================================
     3. QR Code 產生器（自製編碼器，無外部相依）
     ========================================================= */
  function renderQr(root) {
    var text = input('text', 'tools.textToQr', 'https://bbailan.github.io/bl/');
    var size = input('number', null, 256);
    size.min = '128'; size.max = '1024'; size.step = '32';

    var holder = el('div', 'tw-qr');
    var st = statusBox();
    var dlWrap = el('div', 'tw-row');

    function renderQr() {
      var content = text.value;
      holder.innerHTML = '';
      dlWrap.innerHTML = '';
      if (!content) { st.err(t('tools.textToQr') + ' — empty'); return; }
      var px = Math.min(1024, Math.max(128, parseInt(size.value, 10) || 256));
      var matrix = qrEncode(content);
      if (!matrix) { st.err('QR 產生失敗：內容過長或格式錯誤'); return; }

      var n = matrix.length;
      var quiet = 4;
      var total = n + quiet * 2;
      var canvas = document.createElement('canvas');
      canvas.width = px; canvas.height = px;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, px, px);
      ctx.fillStyle = '#000000';
      // 用整數邊界切格，避免 round/ceil 混用造成模組重疊或間隙
      var cell = px / total;
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (!matrix[r][c]) continue;
          var x0 = Math.floor((c + quiet) * cell);
          var y0 = Math.floor((r + quiet) * cell);
          var x1 = Math.ceil((c + quiet + 1) * cell);
          var y1 = Math.ceil((r + quiet + 1) * cell);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
      holder.appendChild(canvas);

      var a = el('a', 'tw-dl', t('tools.qrDownload'));
      a.href = canvas.toDataURL('image/png');
      a.download = 'qrcode.png';
      dlWrap.appendChild(a);
      st.ok(matrix.length + ' × ' + matrix.length + ' px');
    }

    text.addEventListener('input', renderQr);
    size.addEventListener('input', renderQr);
    root.appendChild(field('tools.textToQr', text));
    root.appendChild(field('tools.qrSize', size));
    root.appendChild(st.node);
    root.appendChild(holder);
    root.appendChild(dlWrap);
    renderQr();
  }

  /* ---------- QR 編碼器（委派給 qr.js，經過完整 round-trip 驗證） ----------
     實作細節見 /apps/tools/qr.js
  -------------------------------------------------------------------- */
  function qrEncode(text) {
    if (!window.BAILAN_QR) {
      console.error('[BAILAN] qr.js 未載入');
      return null;
    }
    return window.BAILAN_QR.encode(text);
  }

  /* =========================================================
     4. 密碼產生器
     ========================================================= */
  function renderPwd(root) {
    var len = input('number', null, 20);
    len.min = '4'; len.max = '128'; len.step = '1';
    var optU = el('input'); optU.type = 'checkbox'; optU.checked = true;
    var optL = el('input'); optL.type = 'checkbox'; optL.checked = true;
    var optN = el('input'); optN.type = 'checkbox'; optN.checked = true;
    var optS = el('input'); optS.type = 'checkbox'; optS.checked = true;

    var out = el('div', 'tw-list');
    var st = statusBox();

    function optsRow(labelKey, cb) {
      var w = el('label', 'tw-inline');
      w.style.cursor = 'pointer';
      w.appendChild(cb);
      w.appendChild(el('span', null, t(labelKey)));
      return w;
    }

    var opts = el('div', 'tw-row');
    opts.appendChild(optsRow('tools.uppercase', optU));
    opts.appendChild(optsRow('tools.lowercase', optL));
    opts.appendChild(optsRow('tools.numbers', optN));
    opts.appendChild(optsRow('tools.symbols', optS));

    function charset() {
      var s = '';
      if (optU.checked) s += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      if (optL.checked) s += 'abcdefghijklmnopqrstuvwxyz';
      if (optN.checked) s += '0123456789';
      if (optS.checked) s += '!@#$%^&*()-_=+[]{};:,.<>?/~';
      return s;
    }

    function randInt(max) {
      // crypto.getRandomValues 均勻取樣，避免 modulo bias
      var range = 256 - (256 % max);
      var buf = new Uint8Array(1);
      var v;
      do {
        crypto.getRandomValues(buf);
        v = buf[0];
      } while (v >= range);
      return v % max;
    }

    function gen() {
      var set = charset();
      var n = Math.min(128, Math.max(4, parseInt(len.value, 10) || 20));
      if (!set) { st.err('請至少勾選一種字元類型'); out.innerHTML = ''; return; }
      out.innerHTML = '';
      for (var k = 0; k < 5; k++) {
        var pwd = '';
        for (var i = 0; i < n; i++) pwd += set[randInt(set.length)];
        var row = el('div', 'tw-list-item');
        var code = el('code', null, pwd);
        row.appendChild(code);
        var cb = el('button', null, t('common.copy'));
        cb.addEventListener('click', function (e) {
          copyText(code.textContent);
          e.target.textContent = t('common.copied');
          setTimeout(function () { e.target.textContent = t('common.copy'); }, 1400);
        });
        row.appendChild(cb);
        out.appendChild(row);
      }
      st.ok(n + ' characters × 5');
    }

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.generate', 'primary', gen));
    acts.appendChild(copyBtn(function () {
      var first = out.querySelector('code');
      return copyText(first ? first.textContent : '');
    }));

    root.appendChild(field('tools.length', len));
    root.appendChild(opts);
    root.appendChild(acts);
    root.appendChild(st.node);
    root.appendChild(out);
    gen();
  }

  /* =========================================================
     5. 雜湊計算（Web Crypto）
     ========================================================= */
  function renderHash(root) {
    var ta = textarea('tools.hashInput', 'hello bailan');
    var algo = select([
      { value: 'SHA-256', label: 'SHA-256' },
      { value: 'SHA-384', label: 'SHA-384' },
      { value: 'SHA-512', label: 'SHA-512' },
      { value: 'SHA-1', label: 'SHA-1' }
    ], 'SHA-256');
    var out = el('div', 'tw-list');
    var st = statusBox();

    function hex(buf) {
      return Array.from(new Uint8Array(buf)).map(function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    }

    function run() {
      st.hide();
      out.innerHTML = '';
      var text = ta.value;
      if (!text) { st.err('請輸入文字'); return; }
      var enc = new TextEncoder();
      crypto.subtle.digest(algo.value, enc.encode(text)).then(function (buf) {
        var h = hex(buf);
        var row = el('div', 'tw-list-item');
        var code = el('code', null, h);
        row.appendChild(code);
        var cb = el('button', null, t('common.copy'));
        cb.addEventListener('click', function () {
          copyText(h);
          cb.textContent = t('common.copied');
          setTimeout(function () { cb.textContent = t('common.copy'); }, 1400);
        });
        row.appendChild(cb);
        out.appendChild(row);
        st.ok(algo.value + ' · ' + h.length * 4 + ' bits');
      }).catch(function (e) {
        st.err('計算失敗：' + e.message);
      });
    }

    ta.addEventListener('input', run);
    algo.addEventListener('change', run);

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.process', 'primary', run));

    root.appendChild(field('tools.algorithm', algo));
    root.appendChild(field('tools.input', ta));
    root.appendChild(acts);
    root.appendChild(st.node);
    root.appendChild(out);
    root.appendChild(el('p', 'tw-hint', 'SHA-1 僅供相容性用途，不建議用於安全驗證。MD5 需在支援時另行計算。'));
    run();
  }

  /* =========================================================
     6. 時間戳轉換
     ========================================================= */
  function renderTs(root) {
    var tsInput = input('text', 'tools.unix', '');
    var msInput = input('text', 'tools.millis', '');
    var dtInput = input('text', 'tools.datetime', '');
    var st = statusBox();

    function fmt(d) {
      function p(n) { return String(n).padStart(2, '0'); }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
             ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    function syncFromDate(d) {
      tsInput.value = Math.floor(d.getTime() / 1000);
      msInput.value = d.getTime();
      dtInput.value = fmt(d);
    }

    function run() {
      var d = new Date();
      if (tsInput.value && /^\d+$/.test(tsInput.value.trim())) {
        d = new Date(parseInt(tsInput.value, 10) * 1000);
      } else if (msInput.value && /^\d+$/.test(msInput.value.trim())) {
        d = new Date(parseInt(msInput.value, 10));
      } else if (dtInput.value) {
        var parsed = new Date(dtInput.value.replace(' ', 'T'));
        if (!isNaN(parsed.getTime())) d = parsed;
      }
      syncFromDate(d);
      st.ok(fmt(d) + ' · ' + d.toLocaleString());
    }

    [tsInput, msInput, dtInput].forEach(function (i) {
      i.addEventListener('input', run);
    });

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.now', 'primary', function () {
      tsInput.value = ''; msInput.value = ''; dtInput.value = '';
      run();
    }));

    root.appendChild(field('tools.unix', tsInput));
    root.appendChild(field('tools.millis', msInput));
    root.appendChild(field('tools.datetime', dtInput));
    root.appendChild(acts);
    root.appendChild(st.node);
    run();
  }

  /* =========================================================
     7. 文字差異比對
     ========================================================= */
  function renderDiff(root) {
    var taA = textarea('tools.textA', 'apple\nbanana\ncherry');
    var taB = textarea('tools.textB', 'apple\nblueberry\ncherry\ndate');
    var out = el('div', 'tw-diff');
    var st = statusBox();

    function run() {
      var a = taA.value.split('\n');
      var b = taB.value.split('\n');
      var n = Math.max(a.length, b.length);
      var adds = 0, dels = 0;
      out.innerHTML = '';
      for (var i = 0; i < n; i++) {
        var la = a[i], lb = b[i];
        var line;
        if (la === lb) {
          line = el('div', 'd-same', '  ' + (la == null ? '' : la));
        } else if (la == null) {
          line = el('div', 'd-add', '+ ' + lb);
          adds++;
        } else if (lb == null) {
          line = el('div', 'd-del', '- ' + la);
          dels++;
        } else {
          line = el('div', 'd-del', '- ' + la);
          var line2 = el('div', 'd-add', '+ ' + lb);
          out.appendChild(line);
          out.appendChild(line2);
          dels++; adds++;
          continue;
        }
        out.appendChild(line);
      }
      if (adds === 0 && dels === 0) st.ok(t('tools.same'));
      else st.info('+' + adds + ' / -' + dels + ' — ' + t('tools.differ'));
    }

    taA.addEventListener('input', run);
    taB.addEventListener('input', run);

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.compare', 'primary', run));

    var grid = el('div', 'tw-grid2');
    grid.appendChild(field('tools.textA', taA));
    grid.appendChild(field('tools.textB', taB));

    root.appendChild(acts);
    root.appendChild(st.node);
    root.appendChild(grid);
    root.appendChild(out);
    run();
  }

  /* =========================================================
     8. Base64 編解碼
     ========================================================= */
  function renderB64(root) {
    var ta = textarea('tools.textA', 'BAILAN 擺爛科技');
    var out = el('textarea', 'tw-area');
    out.readOnly = true;
    var st = statusBox();

    function utf8ToB64(str) {
      var bytes = new TextEncoder().encode(str);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    function b64ToUtf8(b64) {
      var bin = atob(b64.replace(/\s+/g, ''));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }

    function enc() {
      try {
        out.value = utf8ToB64(ta.value);
        st.ok('Base64 · ' + out.value.length + ' chars');
      } catch (e) { st.err(e.message); }
    }
    function dec() {
      try {
        out.value = b64ToUtf8(ta.value);
        st.ok('Decoded · ' + out.value.length + ' chars');
      } catch (e) { st.err('不是合法的 Base64：' + e.message); }
    }

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.encode', 'primary', enc));
    acts.appendChild(button('tools.decode', '', dec));
    acts.appendChild(copyBtn(function () { return copyText(out.value); }));

    var grid = el('div', 'tw-grid2');
    grid.appendChild(field('tools.input', ta));
    grid.appendChild(field('tools.output', out));

    root.appendChild(acts);
    root.appendChild(st.node);
    root.appendChild(grid);
  }

  /* =========================================================
     9. 色彩轉換
     ========================================================= */
  function renderColor(root) {
    var hex = input('text', null, '#4C7DFF');
    var rgb = input('text', null, '76, 125, 255');
    var hsl = input('text', null, '228°, 100%, 65%');
    var swatch = el('div', 'tw-swatch');
    var st = statusBox();

    function parseHex(s) {
      s = s.trim().replace(/^#/, '');
      if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
      return {
        r: parseInt(s.slice(0, 2), 16),
        g: parseInt(s.slice(2, 4), 16),
        b: parseInt(s.slice(4, 6), 16)
      };
    }
    function toHex(r, g, b) {
      return '#' + [r, g, b].map(function (n) {
        return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      }).join('').toUpperCase();
    }
    function toHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      var max = Math.max(r, g, b), min = Math.min(r, g, b);
      var h = 0, s = 0;
      var l = (max + min) / 2;
      var d = max - min;
      if (d) {
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
      }
      return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
    }
    function fromHsl(h, s, l) {
      h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
      var c = (1 - Math.abs(2 * l - 1)) * s;
      var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
      var m = l - c / 2;
      var r = 0, g = 0, b = 0;
      if (h < 60) { r = c; g = x; }
      else if (h < 120) { r = x; g = c; }
      else if (h < 180) { g = c; b = x; }
      else if (h < 240) { g = x; b = c; }
      else if (h < 300) { r = x; b = c; }
      else { r = c; b = x; }
      return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
    }
    function update(r, g, b) {
      swatch.style.background = toHex(r, g, b);
      hex.value = toHex(r, g, b);
      rgb.value = r + ', ' + g + ', ' + b;
      var c = toHsl(r, g, b);
      hsl.value = c.h + '°, ' + c.s + '%, ' + c.l + '%';
      st.ok(toHex(r, g, b));
    }
    function sync() {
      var h = parseHex(hex.value);
      if (h) { update(h.r, h.g, h.b); return; }
      var m = rgb.value.match(/(\d+)\D+(\d+)\D+(\d+)/);
      if (m) { update(+m[1], +m[2], +m[3]); return; }
      var m2 = hsl.value.match(/(-?\d+)\D+(-?\d+)\D+(-?\d+)/);
      if (m2) {
        var c2 = fromHsl(+m2[1], +m2[2], +m2[3]);
        update(c2.r, c2.g, c2.b);
      }
    }
    [hex, rgb, hsl].forEach(function (i) { i.addEventListener('input', sync); });

    root.appendChild(swatch);
    var grid = el('div', 'tw-grid2');
    grid.appendChild(field('tools.hex', hex));
    grid.appendChild(field('tools.rgb', rgb));
    root.appendChild(grid);
    root.appendChild(field('tools.hsl', hsl));
    root.appendChild(st.node);
    sync();
  }

  /* =========================================================
     10. UUID 產生器
     ========================================================= */
  function renderUuid(root) {
    var count = input('number', null, 5);
    count.min = '1'; count.max = '100'; count.step = '1';
    var out = el('div', 'tw-list');
    var st = statusBox();

    function uuidv4() {
      if (crypto.randomUUID) return crypto.randomUUID();
      var b = new Uint8Array(16);
      crypto.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      var h = Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    }

    function gen() {
      var n = Math.min(100, Math.max(1, parseInt(count.value, 10) || 5));
      out.innerHTML = '';
      for (var i = 0; i < n; i++) {
        var id = uuidv4();
        var row = el('div', 'tw-list-item');
        row.appendChild(el('code', null, id));
        var cb = el('button', null, t('common.copy'));
        cb.addEventListener('click', function (e) {
          copyText(id);
          e.target.textContent = t('common.copied');
          setTimeout(function () { e.target.textContent = t('common.copy'); }, 1400);
        });
        row.appendChild(cb);
        out.appendChild(row);
      }
      st.ok(n + ' UUID');
    }

    var acts = el('div', 'tw-row');
    acts.appendChild(button('tools.generate', 'primary', gen));
    acts.appendChild(copyBtn(function () {
      var all = Array.prototype.map.call(out.querySelectorAll('code'), function (c) { return c.textContent; });
      return copyText(all.join('\n'));
    }));

    root.appendChild(field('tools.count', count));
    root.appendChild(acts);
    root.appendChild(st.node);
    root.appendChild(out);
    gen();
  }

  /* =========================================================
     11. 大小寫轉換
     ========================================================= */
  function renderCase(root) {
    var ta = textarea('tools.textA', 'hello world example');
    var out = el('textarea', 'tw-area');
    out.readOnly = true;
    var st = statusBox();

    function words(s) {
      return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    }
    function toSnake(s) {
      return words(s).map(function (w) { return w.toLowerCase(); }).join('_');
    }
    function toCamel(s) {
      return words(s).map(function (w, i) {
        var lw = w.toLowerCase();
        return i === 0 ? lw : lw.charAt(0).toUpperCase() + lw.slice(1);
      }).join('');
    }
    function toPascal(s) {
      var c = toCamel(s);
      return c ? c.charAt(0).toUpperCase() + c.slice(1) : c;
    }
    function toKebab(s) {
      return words(s).map(function (w) { return w.toLowerCase(); }).join('-');
    }
    function toTitle(s) {
      return words(s).map(function (w) {
        var lw = w.toLowerCase();
        return lw.charAt(0).toUpperCase() + lw.slice(1);
      }).join(' ');
    }

    var MODES = [
      { key: 'tools.uCase', fn: function (s) { return s.toUpperCase(); } },
      { key: 'tools.lCase', fn: function (s) { return s.toLowerCase(); } },
      { key: 'tools.camel', fn: toCamel },
      { key: 'tools.pascal', fn: toPascal },
      { key: 'tools.snake', fn: toSnake },
      { key: 'tools.kebab', fn: toKebab },
      { key: 'tools.title', fn: toTitle }
    ];

    var btns = el('div', 'tw-row');
    MODES.forEach(function (m) {
      var b = el('button', 'tw-btn');
      b.type = 'button';
      b.textContent = t(m.key);
      b.addEventListener('click', function () {
        out.value = m.fn(ta.value);
        st.ok(t(m.key));
      });
      btns.appendChild(b);
    });

    var grid = el('div', 'tw-grid2');
    grid.appendChild(field('tools.input', ta));
    grid.appendChild(field('tools.output', out));

    root.appendChild(btns);
    root.appendChild(st.node);
    root.appendChild(grid);
  }

  /* =========================================================
     工具列表 + 工作區
     ========================================================= */
  var grid = $('toolGrid');
  var panel = $('toolPanel');
  var panelBody = $('toolPanelBody');
  var panelTitle = $('toolPanelTitle');
  var panelDesc = $('toolPanelDesc');
  var listSection = $('toolListSection');
  var searchInput = $('toolSearch');
  var countEl = $('toolCount');
  var emptyEl = $('toolEmpty');

  function renderList() {
    var q = (searchInput.value || '').trim().toLowerCase();
    grid.innerHTML = '';
    var shown = 0;
    TOOLS.forEach(function (tool) {
      var name = t(tool.title);
      var desc = t(tool.desc);
      if (q && (name + ' ' + desc + ' ' + tool.key).toLowerCase().indexOf(q) === -1) return;
      shown++;
      var card = el('button', 'tool-card');
      card.type = 'button';
      var ic = el('div', 'tool-card-ic');
      var svg = (window.BAILAN_ICONS && window.BAILAN_ICONS[tool.icon]) || '';
      if (svg) ic.innerHTML = '<span class="ic-svg">' + svg + '</span>';
      else ic.textContent = tool.icon;
      card.appendChild(ic);
      card.appendChild(el('div', 'tool-card-name', name));
      card.appendChild(el('div', 'tool-card-desc', desc));
      card.addEventListener('click', function () { openTool(tool); });
      grid.appendChild(card);
    });
    countEl.textContent = shown + ' ' + t('tools.results');
    emptyEl.hidden = shown !== 0;
  }

  function openTool(tool) {
    panelTitle.textContent = t(tool.title);
    panelDesc.textContent = t(tool.desc);
    panelBody.innerHTML = '';
    panel.hidden = false;
    listSection.hidden = true;
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      tool.render(panelBody);
    } catch (e) {
      console.error(e);
      var err = el('div', 'tw-status show err', '工具載入失敗：' + e.message);
      panelBody.appendChild(err);
    }
  }

  function closeTool() {
    panel.hidden = true;
    panelBody.innerHTML = '';
    listSection.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('toolBack').addEventListener('click', closeTool);
  searchInput.addEventListener('input', renderList);

  // 語系切換 → 重繪列表與目前開啟的工具
  if (I18N) {
    I18N.onChange(function () {
      renderList();
      if (panel && !panel.hidden) {
        var currentKey = panelTitle.textContent;
        TOOLS.forEach(function (tool) {
          if (t(tool.title) === currentKey) { openTool(tool); return; }
        });
      }
    });
  }

  /* 首次渲染：等 i18n 完成語言偵測後再畫，否則卡片文字會用錯語系 */
  function boot() {
    renderList();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
