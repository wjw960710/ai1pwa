/**
 * Service Worker：緩存殼子與所有執行期會用到的資源，以達成離線。
 * build 時編譯為 dist/sw.js。
 *
 * 策略：
 *  - install：預緩存殼子（index.html）。
 *  - 導覽請求：network-first，離線時回退到緩存的 index.html（app shell）。
 *  - 其餘（app JS、Drive API、CDN 依賴…）：stale-while-revalidate，
 *    緩存優先即時回應，背景更新；離線時靠緩存。
 */
/// <reference lib="webworker" />
export type {}; // 使本檔成為模組

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = 'ai1pwa-v3';
const SHELL_ASSETS = ['./', './index.html'];

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL_ASSETS);
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Drive API：不經 SW（避免 stale-while-revalidate 背景一直回打 Drive、撞配額）。
  // 改由 app 層 localStorage 快取（src/shell/runtime/source.ts）控制何時拉取。
  if (url.hostname.endsWith('googleapis.com')) return;

  // 同源的 app/manifest（build:test 本機來源）：network-first，確保重 build 後立刻拿到新版；
  // 離線才回退快取。否則 stale-while-revalidate 會一直吐舊的 app JS（如未更新的 baked seed）。
  if (url.origin === sw.location.origin && (url.pathname.startsWith('/apps/') || url.pathname === '/manifest.json')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const fresh = await fetch(req);
          if (fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        } catch {
          return (await cache.match(req)) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // 導覽請求：network-first → 離線回退到 index.html。
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE);
          cache.put('./index.html', fresh.clone());
          return fresh;
        } catch {
          const cached = await caches.match('./index.html');
          return cached ?? Response.error();
        }
      })(),
    );
    return;
  }

  // 其餘資源：stale-while-revalidate。
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          // 只緩存成功或 opaque 回應。
          if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
          return res;
        })
        .catch(() => undefined);
      return cached ?? (await network) ?? Response.error();
    })(),
  );
});
