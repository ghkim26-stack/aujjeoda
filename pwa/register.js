'use strict';
// 기존 페이지의 UI, 오디오, 로그인 및 데이터 저장 로직을 변경하지 않습니다.
(async () => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const scope = new URL('/aujjeoda/', location.origin).href;
  const worker = new URL('/aujjeoda/mr-pwa-sw.js', location.origin).href;
  if (!location.href.startsWith(scope)) return;
  try {
    const existing = await navigator.serviceWorker.getRegistration(scope);
    if (existing && [existing.active, existing.waiting, existing.installing]
      .some(sw => sw && sw.scriptURL !== worker)) {
      console.warn('[MR PWA] 기존 서비스 워커 발견. 충돌 방지를 위해 등록하지 않습니다.');
      return;
    }
    await navigator.serviceWorker.register(worker, {scope, updateViaCache: 'none'});
  } catch (error) {
    console.warn('[MR PWA] 서비스 워커 등록 실패. 일반 웹 사용은 계속 가능합니다.', error);
  }
})();
