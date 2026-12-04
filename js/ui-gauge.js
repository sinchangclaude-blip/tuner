// ui-gauge.js — 바늘 게이지 (눈금 그리기 + 스프링 물리 바늘 + 초록 빛)
window.Tuner = window.Tuner || {};

(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const CX = 500, CY = 470;      // 바늘이 도는 중심점(SVG 좌표)
  const MAX_CENTS = 50;          // 눈금 끝 = ±50센트
  const MAX_DEG = 60;            // ±50센트일 때 바늘 각도 = ±60도

  // 센트 → 바늘 각도(도). 0센트 = 0도(똑바로 위), +50센트 = +60도(오른쪽)
  const centsToDeg = (c) => (Math.max(-MAX_CENTS, Math.min(MAX_CENTS, c)) / MAX_CENTS) * MAX_DEG;

  // 원 위의 점 구하기: 각도 deg(위쪽이 0도, 시계 방향 +)와 반지름 r
  // 수학 시간의 sin·cos 그대로! x는 sin, y는 cos(화면은 아래로 갈수록 y가 커져서 빼기)
  const polar = (deg, r) => {
    const rad = (deg * Math.PI) / 180;
    return [CX + r * Math.sin(rad), CY - r * Math.cos(rad)];
  };

  // 도넛 조각(부채꼴에서 가운데를 뺀 모양) 경로 — 초록 띠에 쓴다
  const ringSector = (deg0, deg1, r0, r1) => {
    const [ax, ay] = polar(deg0, r1), [bx, by] = polar(deg1, r1);
    const [cx, cy] = polar(deg1, r0), [dx, dy] = polar(deg0, r0);
    return `M${ax} ${ay}A${r1} ${r1} 0 0 1 ${bx} ${by}L${cx} ${cy}A${r0} ${r0} 0 0 0 ${dx} ${dy}Z`;
  };

  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  Tuner.Gauge = class {
    constructor(svg, glowEl, needleWrap, bandWrap) {
      this.glowEl = glowEl;
      this.needleWrap = needleWrap; // 바늘만 따로 담은 상자(HTML div)
      this.bandWrap = bandWrap;     // 밝은 초록 띠만 따로 담은 상자(HTML div)
      this.build(svg, needleWrap.querySelector("svg"), bandWrap.querySelector("svg"));

      // ── 스프링 물리 상태 ──
      this.angle = centsToDeg(-12); // 지금 바늘 각도(도)
      this.vel = 0;                 // 지금 바늘이 도는 빠르기(도/초)
      // 강성 k: 용수철이 얼마나 세게 당기나. 클수록 빨리 따라간다.
      // 감쇠 c: 공기 저항 같은 브레이크. 클수록 덜 출렁인다.
      // ζ(제타) = c / (2√k). 1이면 출렁임 없음, 0.75면 '아주 살짝 넘었다가 자리 잡기'.
      // (값 자체는 smoothing.js가 이미 차분하게 만들어 주므로, 바늘은 한 번 살짝만 넘치고 멈추게)
      this.k = 120;
      this.c = 2 * 0.75 * Math.sqrt(this.k); // ≈ 16.4

      this.glowT = -1; // 빛 퍼짐 진행 시간(초). -1이면 꺼져 있음
      this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    // 눈금판 그리기(처음 한 번만)
    // svg: 움직이지 않는 눈금판, needleSvg: 바늘, bandSvg: 밝은 초록 띠
    // 움직이는 것을 따로 떼어 HTML 상자에 담는 이유:
    //   SVG 안쪽 도형을 돌리면 브라우저가 그림을 매번 다시 그려야 하지만,
    //   HTML 상자를 통째로 돌리거나(transform) 흐리게(opacity) 하면
    //   그래픽 칩(GPU)이 이미 그려 둔 그림을 돌리기만 해서 훨씬 가볍다.
    build(svg, needleSvg, bandSvg) {
      // 눈금: 1센트마다 작은 눈금은 그리지 않고, 5센트마다 짧게, 10센트마다 길게
      for (let c = -50; c <= 50; c += 5) {
        const major = c % 10 === 0;
        const len = major ? 46 : 26;
        const [x, y] = polar(centsToDeg(c), 400);
        // 막대 하나를 만들어 그 자리에서 각도만큼 돌려 놓는다(한 번만, 움직임 아님)
        el("rect", {
          x: x - (major ? 4 : 2.5), y, width: major ? 8 : 5, height: len, rx: 2,
          class: major ? "tick tick-major" : "tick",
          transform: `rotate(${centsToDeg(c)} ${x} ${y})`
        }, svg);
      }
      // 숫자 −50, 0, +50
      [[-50, "−50"], [0, "0"], [50, "+50"]].forEach(([c, t]) => {
        const [x, y] = polar(centsToDeg(c), 455);
        el("text", { x, y: y + 10, class: "tick-label" }, svg).textContent = t;
      });

      // 가운데 ±3센트 초록 띠 (흐린 것 + 밝은 것 겹치기)
      const d = ringSector(centsToDeg(-3), centsToDeg(3), 300, 360);
      el("path", { d, class: "band" }, svg);
      el("path", { d, class: "band-lit" }, bandSvg);

      // 바늘: 기본 바늘 + 상태색 바늘 3개를 겹쳐 그리고, 담은 상자를 통째로 돌린다
      this.needle = needleSvg;
      const nd = `M${CX - 7} ${CY}L${CX - 1.5} ${CY - 390}H${CX + 1.5}L${CX + 7} ${CY}Z`;
      el("path", { d: nd, class: "needle-base" }, this.needle);
      ["flat", "sharp", "ok"].forEach((s) =>
        el("path", { d: nd, class: `needle-color needle-${s}` }, this.needle));
      el("circle", { cx: CX, cy: CY, r: 22, class: "pivot" }, needleSvg);
    }

    // 매 프레임 호출: 목표 센트값과 흐른 시간 dt(초)
    // soft = true면 용수철을 약하게 해서 천천히 움직인다(소리가 끊겨 중앙으로 돌아갈 때)
    update(targetCents, dt, judge, soft = false) {
      const target = centsToDeg(targetCents);

      if (this.reduceMotion) {
        // '애니메이션 줄이기' 설정이면 출렁임 없이 바로 이동
        this.angle = target; this.vel = 0;
      } else {
        // dt를 아주 작은 조각(1/240초 이하)으로 나눠 계산한다.
        // 그래야 60Hz 화면이든 120Hz 화면이든 바늘이 똑같이 움직인다.
        const steps = Math.ceil(dt / (1 / 240));
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          // 뉴턴의 운동 법칙: 힘 = 용수철이 당기는 힘 − 브레이크 힘
          //   용수철 힘 = k × (목표까지 남은 거리)   ← 멀수록 세게 당김
          //   브레이크  = c × (지금 빠르기)          ← 빠를수록 세게 막음
          const k = soft ? this.k * 0.15 : this.k;
          const c = soft ? 2 * Math.sqrt(k) : this.c;          // 천천히 갈 땐 출렁임 없이
          const accel = k * (target - this.angle) - c * this.vel;
          this.vel += accel * h;       // 가속도만큼 빠르기가 바뀌고
          this.angle += this.vel * h;  // 빠르기만큼 각도가 바뀐다
        }
      }
      // 화면에 반영: 회전(transform)만 바꾼다 → 휴대폰 그래픽 칩(GPU)이 처리해서 가볍다
      this.needleWrap.style.transform = `rotate(${this.angle.toFixed(2)}deg)`;

      // 초록 띠 밝기: 0.5초 동안 머무는 만큼 점점 밝아지고(진행 표시), 맞으면 완전히 켜짐
      this.bandWrap.style.opacity = judge.tuned ? 1 : (judge.progress * 0.7).toFixed(3);

      // 맞은 순간 → 빛 퍼짐 시작
      if (judge.justTuned) this.glowT = 0;
      this.updateGlow(dt);
    }

    // 초록 빛이 0.8초 동안 커지면서(scale) 사라진다(opacity)
    updateGlow(dt) {
      if (this.glowT < 0) return;     // 꺼져 있으면 아무것도 안 함
      this.glowT += dt;
      const DURATION = 0.8;
      const t = Math.min(this.glowT / DURATION, 1); // 0 → 1 로 진행
      const ease = 1 - Math.pow(1 - t, 3);           // 처음엔 빠르게, 끝엔 천천히
      const scale = 0.3 + 1.4 * ease;                // 0.3배 → 1.7배로 커짐
      const opacity = 0.95 * (1 - t);                // 0.95 → 0 으로 흐려짐
      this.glowEl.style.transform = `scale(${scale.toFixed(3)})`;
      this.glowEl.style.opacity = opacity.toFixed(3);
      if (t >= 1) {                                  // 다 끝나면 끄고 처음 크기로 되돌림
        this.glowT = -1;
        this.glowEl.style.transform = "scale(.3)";
      }
    }
  };
})();
