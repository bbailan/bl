/* =========================================================
   BAILAN · Service Worker
   ---------------------------------------------------------
   目的：
     1. 加入主畫面後可離線開啟（殼層 + 核心資源）
     2. 靜態資源 stale-while-revalidate → 載入快、不佔流量
     3. API 請求 network-first → 保證資料最新
   ========================================================= */

var VERSION = 'bailan-v4';
var SHELL = 'shell-' + VERSION;
var RUNTIME = 'runtime-' + VERSION;

/* App 殼：離線時至少要能開起來 */
var SHELL_FILES = [
  '/bl/',
  '/bl/app/',
  '/bl/app/index.html',
  '/bl/app/app.css',
  '/bl/app/app.js',
  '/bl/app/apps.registry.json',
  '/bl/app/manifest.webmanifest',
  '/bl/assets/i18n.css',
  '/bl/assets/i18n.js',
  '/bl/assets/logo.css',
  '/bl/manifest.webmanifest',
  '/bl/index.html',
  '/bl/blueprint.html'
];

/* 安裝：預快取殼層（失敗不阻塞安裝） */
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL).then(function (cache) {
      return Promise.all(
        SHELL_FILES.map(function (url) {
          return cache.add(new Request(url, { cache: 'reload' })).catch(function () {
            /* 單一檔案失敗不影響整體安裝 */
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

/* 啟用：清掉舊版快取 */
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== SHELL && k !== RUNTIME) return caches.delete(k);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

/* 請求處理 */
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);

  /* 跨網域（Supabase API 等）→ network-first，失敗不快取 */
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(req).catch(function () {
        return new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  /* 導覽請求 → network-first，離線時回退到快取的 App 殼 */
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(RUNTIME).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('/bl/app/index.html') || caches.match('/bl/app/');
        });
      })
    );
    return;
  }

  /* 靜態資源 → stale-while-revalidate */
  event.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(RUNTIME).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});

/* 讓頁面可以主動要求更新 */
self.addEventListener('message', function (event) {
  if (event.data === 'skipWaiting') self.skipWaiting();
});
