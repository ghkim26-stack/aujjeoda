'use strict';
const SCOPE = self.registration.scope;
const CACHE_PREFIX = 'aujjeoda-mr-pwa-offline-';
const CACHE = CACHE_PREFIX + 'v1';
const OFFLINE = new URL('pwa/offline.html', SCOPE).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(OFFLINE, {cache: 'reload', credentials: 'omit', redirect: 'error'});
    if (!response.ok || !(response.headers.get('content-type') || '').includes('text/html')) {
      throw new Error('Offline page must be public HTML');
    }
    const cache = await caches.open(CACHE);
    await cache.put(OFFLINE, response);
  })());
});

// 연습 도중 새 작업자로 강제 전환하지 않습니다.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE)
      .map(k => caches.delete(k)));
  })());
});

// 기존 로그인/API/음원/Range 요청을 가로채거나 Cache Storage에 저장하지 않습니다.
// 시작 페이지로 이동할 때 연결 실패에 한해 공개 안내 페이지만 표시합니다.
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      url.origin !== self.location.origin ||
      ![new URL(SCOPE).pathname, new URL('index.html', SCOPE).pathname].includes(url.pathname) ||
      url.search || request.headers.has('range') || request.headers.has('authorization')) return;
  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(CACHE);
      return (await cache.match(OFFLINE)) || new Response('인터넷 연결이 필요합니다.', {
        status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
      });
    }
  })());
});
