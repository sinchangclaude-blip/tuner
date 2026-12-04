// sw.js — 서비스 워커: 앱 파일을 휴대폰에 저장해 두고, 인터넷이 없어도 앱이 열리게 한다
//
// ★ 파일을 고치거나 추가하면 아래 VERSION 숫자를 꼭 올린다.
//   숫자가 바뀌어야 휴대폰이 "새 버전이 나왔구나" 하고 새 파일을 다시 받는다.
const VERSION = "tuner-v1.3.0";

// 저장해 둘 파일 목록(새 파일을 만들면 여기에도 추가)
const FILES = [
  "./",
  "./index.html",
  "./test.html",
  "./manifest.json",
  "./css/tokens.css",
  "./css/base.css",
  "./css/gauge.css",
  "./css/strobe.css",
  "./css/headstock.css",
  "./css/sheets.css",
  "./css/test.css",
  "./js/note-math.js",
  "./js/tunings.js",
  "./js/pitch-engine.js",
  "./js/audio-input.js",
  "./js/device.js",
  "./js/tune-judge.js",
  "./js/ui-gauge.js",
  "./js/ui-strobe.js",
  "./js/ui-headstock.js",
  "./js/app.js",
  "./js/test-page.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./css/wheel.css",
  "./js/ui-wheel.js",
  "./js/smoothing.js",
  "./js/partials.js",
  "./fonts/Pretendard-subset.woff2",
  "./fonts/Manrope-Variable-latin.woff2"
];

// ① 설치: 처음 방문(또는 VERSION이 바뀜) → 파일을 모두 내려받아 저장
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting())          // 기다리지 않고 바로 새 버전 사용
  );
});

// ② 활성화: 예전 버전 저장소는 지운다(휴대폰 공간 절약)
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ③ 요청 가로채기: 저장해 둔 파일이 있으면 그걸 바로 준다(빠르고, 비행기 모드에서도 됨).
//    없으면 인터넷에서 받아 온다.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(event.request))
  );
});
