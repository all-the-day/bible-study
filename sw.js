/* ============ Service Worker（核心代码缓存 + 直通网络） ============
   2026-12-20 起：/data/* 不再做 SW 级别的 stale-while-revalidate 缓存。
   原因：离线数据改由用户「手动下载」到本机（offline.js 管 Cache Storage 里的
   `bible-study-offline` 缓存；APK 是原生目录 + OfflineStore 插件），下载后
   app.js 的 fetch 拦截层直接把请求打回本机副本；没下载的内容一律走网络
   （不再是「每次启动偷偷缓存一份旧数据」——用户能明确知道哪些内容离线可用）。
   SW 只负责：核心文件网络优先（离线回退缓存）+ /data/* 直通网络（不缓存）。 */

const CACHE = 'bible-study-v9';                       // v9：核心文件加 offline.js 且 /data 不再进 DATA_CACHE
const LEGACY_DATA_CACHES = ['bible-study-data-v7', 'bible-study-data-v6', 'bible-study-data-v5', 'bible-study-data-v4'];
const ASSETS = ['/', '/index.html', '/style.css', '/app.js', '/offline.js', '/sync.js', '/update.js', '/vendor/qrcode.js', '/manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE && LEGACY_DATA_CACHES.includes(k))   // 保留离线包缓存 bible-study-offline
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // 跨域请求（duoban.xyz KV 同步 / GitHub API / OSS 音频）不代理、不缓存
  if (url.origin !== self.location.origin) return;

  // /data/* 一律直通网络（不 respondWith = 浏览器原生网络请求）：
  // 离线包命中在 app.js 的 fetch 拦截层处理（已下载读本机副本，未下载走网络失败可重试）。
  // 这里不能 respondWith(fetch(...)) 缓存：那正是「每次从服务器重新拉取 + 旧缓存残留」的来源。
  if (url.pathname.startsWith('/data/')) return;

  // 核心文件：网络优先，失败才回退缓存（保证代码更新即时生效；离线时仍能开 App）
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || Response.error()))
  );
});
