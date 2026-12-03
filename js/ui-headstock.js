// ui-headstock.js — 헤드 그림과 페그의 상태(선택·맞음·체크)
// 줄 수(4·5·6)에 맞춰 페그를 왼쪽·오른쪽에 나눠 그린다.
window.Tuner = window.Tuner || {};

(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  // 헤드 위치·크기 (Canva 시안 A와 같은 숫자, 1080px 폭 기준)
  const HL = 320, HT = 1640, HW = 440, HH = 520;
  const TOP = 1740, BOTTOM = 2000;     // 페그를 놓을 높이 범위
  const NUT_Y = 2150;                  // 너트(줄이 걸치는 흰 막대) 높이
  const KNOB_R = 44, POST_R = 16;      // 손잡이 반지름, 기둥 반지름

  Tuner.Headstock = class {
    constructor(svg, onPegTap) {
      this.svg = svg;
      this.onPegTap = onPegTap;
      this.pegs = [];
      this.labels = [];
    }

    // 줄 목록이 바뀌면(기타 6줄 ↔ 베이스 4·5줄 ↔ 현악기 4줄) 그림을 새로 그린다
    setStrings(strings) {
      const n = strings.length;
      if (n !== this.count) this.build(n);
      strings.forEach((st, i) => { this.labels[i].textContent = `${st.no} ${st.name}`; });
    }

    build(n) {
      const s = this.svg;
      s.textContent = "";
      this.pegs = []; this.labels = []; this.count = n;

      // 1) 헤드 몸통: 곡선(C) 몇 개로 만든 특정 브랜드가 아닌 모양
      const w = HW, h = HH;
      const body =
        `M${w * .3} ${h}C${w * .12} ${h * .6} ${w * .02} ${h * .35} ${w * .08} ${h * .12}` +
        `C${w * .18} ${h * -.02} ${w * .42} ${h * .06} ${w * .55} ${h * .02}` +
        `C${w * .72} ${h * -.03} ${w * .95} ${h * .04} ${w * .93} ${h * .16}` +
        `C${w * .98} ${h * .38} ${w * .86} ${h * .62} ${w * .7} ${h}Z`;
      el("path", { d: body, class: "head-body", transform: `translate(${HL} ${HT})` }, s);

      // 2) 페그 자리: 왼쪽에 앞쪽 절반(굵은 줄), 오른쪽에 나머지. 5줄이면 3+2
      const left = Math.ceil(n / 2), right = n - left;
      const rowsY = (cnt) => Array.from({ length: cnt }, (_, i) =>
        cnt === 1 ? (TOP + BOTTOM) / 2 : TOP + ((BOTTOM - TOP) * i) / (cnt - 1));
      const ly = rowsY(left), ry = rowsY(right);
      const spots = [];
      for (let i = 0; i < left; i++)  spots[i]         = { side: "L", y: ly[i], post: HL + 110,      knob: HL - 70 };
      for (let i = 0; i < right; i++) spots[n - 1 - i] = { side: "R", y: ry[i], post: HL + HW - 110, knob: HL + HW + 70 };

      // 3) 줄: 기둥에서 너트까지 직선
      const strings = el("g", {}, s);
      spots.forEach((p, idx) => {
        const nx = 470 + (140 * idx) / Math.max(1, n - 1);
        el("path", { d: `M${p.post} ${p.y}L${nx} ${NUT_Y}V2190`, class: "string" }, strings);
      });
      el("rect", { x: 440, y: NUT_Y - 8, width: 200, height: 16, rx: 4, class: "nut" }, s);

      // 4) 페그: 층을 미리 다 겹쳐 둔다 (빛 → 금속 → 주황 테두리 → 초록 테두리 → 체크)
      spots.forEach((p, idx) => {
        const g = el("g", { class: "peg", "data-idx": idx, role: "button", tabindex: 0 }, s);
        const x0 = Math.min(p.knob, p.post), x1 = Math.max(p.knob, p.post);
        el("rect", { x: x0 - 70, y: p.y - 62, width: x1 - x0 + 140, height: 124, class: "peg-hit" }, g);
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R + 34, class: "peg-glow" }, g);
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R + 34, class: "peg-okglow" }, g); // 맞으면 초록 빛
        el("rect", { x: x0, y: p.y - 9, width: x1 - x0, height: 18, class: "peg-metal" }, g); // 축
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R, class: "peg-metal" }, g);              // 손잡이
        el("circle", { cx: p.post, cy: p.y, r: POST_R, class: "peg-post" }, g);               // 기둥
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R, class: "peg-sel" }, g);
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R, class: "peg-ok" }, g);
        const chk = el("g", { class: "peg-check" }, g);
        el("circle", { cx: p.knob, cy: p.y, r: 26 }, chk);
        el("path", { d: `M${p.knob - 12} ${p.y + 1}l8 8l15 -17` }, chk);
        // 고정 표시(자물쇠 대신 작은 점 두 개 테두리): 고정 중이면 보인다
        el("circle", { cx: p.knob, cy: p.y, r: KNOB_R + 14, class: "peg-lock" }, g);

        const label = el("text", {
          x: p.side === "L" ? 16 : 1064, y: p.y + 21,
          "text-anchor": p.side === "L" ? "start" : "end", class: "peg-label"
        }, g);

        g.addEventListener("click", () => this.onPegTap(idx));
        this.pegs.push(g);
        this.labels.push(label);
      });
    }

    // 상태 표시: 클래스만 붙였다 뗀다. 실제 변화는 CSS의 opacity·transform 전환이 맡는다
    setSelected(idx) {
      this.pegs.forEach((g, i) => g.classList.toggle("is-selected", i === idx));
    }
    setLocked(idx) {
      this.pegs.forEach((g, i) => g.classList.toggle("is-locked", i === idx));
    }
    setTuned(idx, on) {
      if (this.pegs[idx]) this.pegs[idx].classList.toggle("is-tuned", on);
    }
    isTuned(idx) {
      return !!this.pegs[idx] && this.pegs[idx].classList.contains("is-tuned");
    }
    clearTuned() {
      this.pegs.forEach((g) => g.classList.remove("is-tuned"));
    }
  };
})();
