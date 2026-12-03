// ui-wheel.js — 크로매틱 전용: 12음 원판(NoteWheel)과 88건반(Keyboard)
//
// 원판 아이디어: 한 옥타브의 12음을 시계처럼 둥글게 놓는다. 맨 위가 C, 시계 방향으로 C# D … B.
// 음 하나 = 360° ÷ 12 = 30°, 1센트 = 0.3°. 그래서 들어온 음의 '정확한 높이'를 각도로 바꾸면
// 바늘이 음이름 사이 어디쯤인지 바로 보인다(음이름 정가운데 = 정확히 맞음).
window.Tuner = window.Tuner || {};

(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const C = 200;                                   // 원판 중심(SVG 좌표)
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  // 각도(위쪽 0°, 시계 방향 +)와 반지름 → 점 좌표. sin·cos 그대로!
  const polar = (deg, r) => {
    const a = (deg * Math.PI) / 180;
    return [C + r * Math.sin(a), C - r * Math.cos(a)];
  };

  Tuner.NoteWheel = class {
    constructor(svg, needleWrap, glowEl) {
      this.needleWrap = needleWrap;
      this.glowEl = glowEl;
      this.build(svg, needleWrap.querySelector("svg"));
      // 스프링 물리(ui-gauge.js와 같은 원리): 각도·회전 빠르기
      this.angle = 0; this.vel = 0;
      this.k = 150; this.c = 2 * 0.7 * Math.sqrt(this.k);
      this.active = -1;
      this.glowT = -1;
      this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    build(svg, nsvg) {
      // 그라디언트 정의(금속 테, 어두운 판, 바늘 중심 뚜껑). 색은 CSS 변수에서 가져온다
      const defs = el("defs", {}, svg);
      const lg = el("linearGradient", { id: "wBezel", x1: "0", y1: "0", x2: "1", y2: "1" }, defs);
      [["0", "var(--accent)", ".55"], [".3", "var(--metal)", ".85"], [".62", "var(--surface)", "1"], ["1", "var(--accent)", ".35"]]
        .forEach(([o, c, a]) => el("stop", { offset: o, style: `stop-color:${c};stop-opacity:${a}` }, lg));
      const rg = el("radialGradient", { id: "wFace", cx: ".5", cy: ".42", r: ".6" }, defs);
      [["0", "var(--surface)"], ["1", "var(--bg)"]].forEach(([o, c]) => el("stop", { offset: o, style: `stop-color:${c}` }, rg));
      const nd = el("defs", {}, nsvg);
      const hg = el("radialGradient", { id: "wHub", cx: ".4", cy: ".35", r: ".7" }, nd);
      [["0", "var(--text)"], [".55", "var(--metal)"], ["1", "var(--surface)"]].forEach(([o, c]) => el("stop", { offset: o, style: `stop-color:${c}` }, hg));

      // 바깥 테(도넛)와 안쪽 판
      el("path", { d: `M${C} 2A198 198 0 1 1 ${C - 0.01} 2ZM${C} 40A160 160 0 1 0 ${C + 0.01} 40Z`, class: "w-bezel", "fill-rule": "evenodd" }, svg);
      el("circle", { cx: C, cy: C, r: 197, class: "w-bezel-line" }, svg);
      el("circle", { cx: C, cy: C, r: 160, class: "w-face" }, svg);
      el("circle", { cx: C, cy: C, r: 160, class: "w-bezel-line" }, svg);

      // 눈금: 10센트마다(한 바퀴에 120개). 음 정가운데는 길게, 두 음 사이(50센트)는 중간 길이
      for (let i = 0; i < 120; i++) {
        const deg = i * 3;                           // 10센트 = 3°
        const major = i % 10 === 0, half = i % 10 === 5;
        const len = major ? 20 : half ? 12 : 7;
        const w = major ? 3.2 : half ? 2 : 1.3;
        const [x, y] = polar(deg, 154);
        el("rect", {
          x: x - w / 2, y, width: w, height: len, rx: w / 2,
          class: major ? "w-tick w-tick-major" : "w-tick",
          transform: `rotate(${deg} ${x} ${y})`
        }, svg);
      }

      // 음이름 12개: 흐린 글자 + 밝은 글자(겹침)
      this.lit = [];
      NAMES.forEach((n, i) => {
        const [x, y] = polar(i * 30, 179);
        const make = (cls) => {
          const t = el("text", { x, y, class: `w-label ${cls}` }, svg);
          t.textContent = n[0];
          if (n[1]) { const s = el("tspan", { "font-size": "16", dy: "-7" }, t); s.textContent = "#"; }
          return t;
        };
        make("w-label-dim");
        this.lit.push(make("w-label-lit"));
      });

      // 바늘(따로 담은 상자 안): 가운데에서 바깥 눈금까지 가늘어지는 모양 + 상태색 겹침 + 중심 뚜껑
      const d = `M${C - 7} ${C}L${C - 1.6} ${C - 150}H${C + 1.6}L${C + 7} ${C}Z`;
      el("path", { d, class: "wn-body" }, nsvg);
      ["flat", "sharp", "ok"].forEach((s) => el("path", { d, class: `wn-color wn-${s}` }, nsvg));
      el("circle", { cx: C, cy: C, r: 20, class: "wn-hub" }, nsvg);
    }

    // midi: 소수점 있는 음 번호(예: 69.12 = A4보다 12센트 높음). null이면 소리 없음
    update(midi, dt, judge, soft) {
      if (midi !== null && midi !== undefined) {
        // 각도 = (12음 중 몇 번째 + 센트/100) × 30°. C가 0°
        let target = ((((midi % 12) + 12) % 12)) * 30;
        // B(330°)에서 C(0°)로 넘어갈 때 바늘이 거꾸로 한 바퀴 돌지 않게, '가까운 쪽'으로 돌린다
        let diff = target - this.angle;
        diff = ((diff + 180) % 360 + 360) % 360 - 180;
        target = this.angle + diff;
        this.spring(target, dt, soft);

        const pc = ((Math.round(midi) % 12) + 12) % 12;   // 지금 가장 가까운 음
        if (pc !== this.active) {
          if (this.active >= 0) this.lit[this.active].classList.remove("is-on");
          this.lit[pc].classList.add("is-on");
          this.active = pc;
        }
      } else {
        this.vel *= Math.exp(-6 * dt);                     // 소리 없으면 천천히 멈춤
      }
      this.needleWrap.style.transform = `rotate(${this.angle.toFixed(2)}deg)`;

      if (judge.justTuned) this.glowT = 0;
      this.updateGlow(dt);
    }

    clearActive() {
      if (this.active >= 0) this.lit[this.active].classList.remove("is-on");
      this.active = -1;
    }

    // 스프링: 힘 = k×(남은 거리) − c×(빠르기). 1/240초 조각으로 나눠 계산(60Hz·120Hz 같은 속도)
    spring(target, dt, soft) {
      if (this.reduceMotion) { this.angle = target; this.vel = 0; return; }
      const steps = Math.ceil(dt / (1 / 240)), h = dt / steps;
      const k = soft ? this.k * 0.15 : this.k, c = soft ? 2 * Math.sqrt(k) : this.c;
      for (let i = 0; i < steps; i++) {
        this.vel += (k * (target - this.angle) - c * this.vel) * h;
        this.angle += this.vel * h;
      }
    }

    // 맞은 순간 원판 가운데에서 초록 빛이 퍼짐(크기는 transform, 흐려짐은 opacity)
    updateGlow(dt) {
      if (this.glowT < 0) return;
      this.glowT += dt;
      const t = Math.min(this.glowT / 0.8, 1), ease = 1 - Math.pow(1 - t, 3);
      this.glowEl.style.transform = `scale(${(0.3 + 1.4 * ease).toFixed(3)})`;
      this.glowEl.style.opacity = (0.95 * (1 - t)).toFixed(3);
      if (t >= 1) { this.glowT = -1; this.glowEl.style.transform = "scale(.3)"; }
    }
  };

  // ── 88건반: A0(MIDI 21) ~ C8(MIDI 108) ──
  const isBlack = (m) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
  Tuner.Keyboard = class {
    constructor(whiteBox, blackBox, mark) {
      this.mark = mark;
      this.pos = {};                                  // MIDI → 흰 건반 단위 위치
      let w = 0;
      for (let m = 21; m <= 108; m++) {
        if (!isBlack(m)) {
          const i = document.createElement("i");
          if (m % 12 === 0) i.className = "c";         // C 건반은 살짝 황동빛(옥타브 기준점)
          whiteBox.appendChild(i);
          this.pos[m] = w; w++;
        } else {
          const i = document.createElement("i");
          // 검은 건반은 두 흰 건반의 경계에 걸쳐 있다
          i.style.left = `calc(${(w / 52) * 100}% - (100% / 52 * .31))`;
          blackBox.appendChild(i);
          this.pos[m] = w - 0.5;
        }
      }
      this.last = null;
    }
    // 지금 음의 건반에 점 표시. 점 상자를 '흰 건반 폭 × 위치'만큼 옮긴다(transform)
    show(midi) {
      const m = midi === null ? null : Math.round(midi);
      if (m === this.last) return;
      this.last = m;
      if (m === null || this.pos[m] === undefined) { this.mark.classList.remove("is-on"); return; }
      this.mark.style.transform = `translateX(${this.pos[m] * 100}%)`;
      this.mark.classList.toggle("is-black", isBlack(m));
      this.mark.classList.add("is-on");
    }
  };
})();
