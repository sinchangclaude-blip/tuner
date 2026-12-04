// smoothing.js — 바늘이 휙휙 움직이지 않게 센트값을 부드럽게 만드는 도구 (화면을 건드리지 않는 순수 계산)
//
// 문제: 기타 줄 소리는 공명·맥놀이·잡음 때문에 측정값이 매 순간 ±1~3센트씩 떨린다.
//       그대로 바늘에 보내면 좌우로 바쁘게 움직여 높은지 낮은지 읽기 어렵다.
// 해결(적응형 평활, '1€ 필터' 방식):
//   - 값이 '조금씩' 떨릴 때는 → 아주 천천히 따라가서 바늘이 차분하다(떨림 무시)
//   - 값이 '크게·빠르게' 변할 때는(페그를 돌리는 중) → 빨리 따라가서 반응이 늦지 않다
//   즉, 변화 속도에 따라 '얼마나 천천히 따라갈지'를 매번 다시 정한다.
window.Tuner = window.Tuner || {};

Tuner.CentsSmoother = class {
  // 반응 속도 프리셋
  //   minHz: 가만히 있을 때의 따라가는 빠르기(작을수록 차분)
  //   beta : 값이 빨리 변할 때 얼마나 더 빨라질지
  static PRESETS = {
    smooth: { minHz: 0.5, beta: 0.025 },   // 부드럽게(기본): 차분, 약 0.3초 늦게 따라감
    normal: { minHz: 1.2, beta: 0.05 },    // 보통
    fast:   { minHz: 3.0, beta: 0.1 }      // 빠르게: 거의 그대로
  };

  constructor(preset = "smooth") {
    this.setPreset(preset);
    this.reset();
  }
  setPreset(name) {
    this.p = Tuner.CentsSmoother.PRESETS[name] || Tuner.CentsSmoother.PRESETS.smooth;
  }
  reset() {
    this.x = null;     // 지금 보여 주는 값
    this.dx = 0;       // 값이 변하는 빠르기(센트/초), 이것도 살짝 평활
    this.t = null;
  }

  // 1차 저역 통과 필터의 '섞는 비율': 차단 빠르기 fc(Hz)와 시간 간격 dt(초)로 정해진다
  //   비율 = 1 ÷ (1 + 1/(2π·fc·dt))  → fc가 클수록, dt가 길수록 새 값을 많이 섞음
  static alpha(fc, dt) {
    const tau = 1 / (2 * Math.PI * fc);
    return 1 / (1 + tau / dt);
  }

  // 새 센트값을 넣으면 부드럽게 만든 값을 돌려준다. t: 지금 시각(초)
  update(cents, t) {
    // 처음이거나, 25센트 넘게 갑자기 바뀌면(다른 줄·다른 음) 바로 그 값에서 새로 시작
    if (this.x === null || Math.abs(cents - this.x) > 25) {
      this.x = cents; this.dx = 0; this.t = t;
      return this.x;
    }
    const dt = Math.max(1e-3, Math.min(0.1, t - this.t));
    this.t = t;
    // ① 변화 빠르기 추정(이것도 1Hz로 살짝 부드럽게)
    const rawDx = (cents - this.x) / dt;
    this.dx += Tuner.CentsSmoother.alpha(1.0, dt) * (rawDx - this.dx);
    // ② 변화가 빠를수록 차단 빠르기를 올린다 → 페그를 돌릴 땐 빨리, 가만히 있을 땐 차분하게
    const fc = this.p.minHz + this.p.beta * Math.abs(this.dx);
    this.x += Tuner.CentsSmoother.alpha(fc, dt) * (cents - this.x);
    return this.x;
  }
};
