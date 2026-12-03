// ui-strobe.js — 스트로브 띠 (줄무늬가 센트값에 비례한 속도로 흐름)
//
// 진짜 스트로브 튜너의 원리: 음이 높으면 무늬가 한쪽으로, 낮으면 반대쪽으로 흐르고,
// 정확히 맞으면 무늬가 멈춰 보인다. 많이 틀릴수록 빨리 흐른다.
window.Tuner = window.Tuner || {};

Tuner.Strobe = class {
  constructor(trackEl, period = 24) {
    this.track = trackEl;
    this.period = period;   // 줄무늬 한 칸 폭(px). css/strobe.css의 --period와 같아야 한다
    this.offset = 0;        // 지금 무늬가 밀려 있는 거리(px), 항상 0 ~ period 사이
    this.PX_PER_CENT = 8;   // 1센트 틀릴 때 1초에 8px 흐름 → 50센트면 1초에 400px
  }

  update(cents, dt, tuned) {
    // 속도(px/초) = 센트 × 8. 높음(+)이면 오른쪽, 낮음(−)이면 왼쪽.
    // 0센트면 속도도 0 → 무늬가 멈춘다. 맞음 판정이 나면 완전히 멈춘다.
    const speed = tuned ? 0 : cents * this.PX_PER_CENT;

    // 거리 = 속도 × 시간 (과학 시간의 그 공식!)
    this.offset += speed * dt;

    // 한 칸(period)만큼 가면 처음 자리와 똑같은 모양이 된다.
    // 그래서 나머지(%)만 남겨서 0 ~ period 사이로 되돌린다 → 끝없이 흐르는 것처럼 보임
    this.offset = ((this.offset % this.period) + this.period) % this.period;

    // 띠는 한 칸 더 길게 만들어 두었으니, period만큼 왼쪽에서 시작해 offset만큼 민다
    this.track.style.transform = `translate3d(${(this.offset - this.period).toFixed(2)}px,0,0)`;
  }
};
