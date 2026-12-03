// device.js — 휴대폰 기능 모음: 진동, 화면 꺼짐 방지(Wake Lock), 서비스 워커 등록
// 기능이 없는 기기·브라우저에서도 앱이 멈추지 않도록 모두 '있으면 쓰고, 없으면 조용히 넘어가기'로 만든다.
window.Tuner = window.Tuner || {};

Tuner.Device = {
  // 맞았을 때 짧게 한 번 진동(40ms). 안드로이드 Chrome은 지원, 아이폰 Safari는 지원 안 함
  vibrate(ms = 40) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 무시 */ }
  },

  // ── 화면 꺼짐 방지 ──
  // 튜닝 중(마이크가 켜져 있는 동안)에만 켠다.
  // 다른 앱으로 갔다 오면 브라우저가 자동으로 풀어 버리므로, 돌아왔을 때 다시 요청한다.
  _lock: null,
  _wanted: false,
  async keepAwake(on) {
    this._wanted = on;
    if (on) {
      if (this._lock || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
      try {
        this._lock = await navigator.wakeLock.request("screen");
        this._lock.addEventListener("release", () => { this._lock = null; });
      } catch (e) { this._lock = null; }        // 배터리 절약 모드 등으로 거절될 수 있음
    } else if (this._lock) {
      try { await this._lock.release(); } catch (e) { /* 무시 */ }
      this._lock = null;
    }
  },
  get awake() { return !!this._lock; },

  // ── 서비스 워커 등록(오프라인 사용) ──
  // https 주소(GitHub Pages)나 내 컴퓨터(localhost)에서만 된다.
  registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("sw.js").catch((e) => console.log("[tuner] 서비스 워커 등록 실패:", e.message));
  },

  // 홈 화면에 설치해서 '앱처럼' 열었는가?
  get installed() {
    return matchMedia("(display-mode: standalone)").matches;
  }
};

// 다시 화면으로 돌아오면 Wake Lock 다시 요청
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Tuner.Device._wanted) Tuner.Device.keepAwake(true);
});
