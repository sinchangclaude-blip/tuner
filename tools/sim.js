// tools/sim.js — 휴대폰 마이크로 들은 실제 줄 소리를 흉내 낸 시험 소리 만들기 + 엔진 채점
// 사용: node tools/sim.js
global.window = global;
const path = require("path");
const J = (f) => require(path.join(__dirname, "..", "js", f));
J("note-math.js"); J("tunings.js"); J("partials.js"); J("pitch-engine.js");
try { J("smoothing.js"); } catch (e) {}
const sr = 48000;
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// 2차 필터(휴대폰 마이크의 저음 손실 = 고역 통과, 고음 손실 = 저역 통과)
function biquad(x, type, fc, q = 0.707) {
  const w = 2 * Math.PI * fc / sr, cw = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b = type === "hp" ? [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2] : [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
  const a1 = -2 * cw / a0, a2 = (1 - al) / a0, b0 = b[0] / a0, b1 = b[1] / a0, b2 = b[2] / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
}

// 줄 하나: 배음 비조화성 B, 튕긴 직후 음 높음(진폭²에 비례), 배음별 감쇠, 튕김 잡음
function string(d, f0, { start = 0.3, dur = 3, amp = 0.35, B = 0.0001, decay = 1.0, glide = 12, pluckPos = 0.2 } = {}) {
  const s0 = Math.floor(start * sr), n = Math.floor(dur * sr), ph = new Float64Array(40);
  for (let i = 0; i < n && s0 + i < d.length; i++) {
    const t = i / sr, env = Math.exp(-decay * t);
    const g = Math.pow(2, glide * env * env / 1200);            // 크게 떨 때 음이 높아짐(장력 증가)
    let x = 0;
    for (let k = 1; k <= 30; k++) {
      const fk = k * f0 * Math.sqrt(1 + B * k * k) * g; if (fk > sr / 2) break;
      ph[k] += 2 * Math.PI * fk / sr;
      const a = Math.abs(Math.sin(Math.PI * k * pluckPos)) / (k * 0.9);   // 튕긴 위치에 따른 배음 세기
      x += a * Math.exp(-decay * t * (0.5 + 0.12 * k)) * Math.sin(ph[k]);
    }
    if (t < 0.012) x += 0.8 * gauss() * (1 - t / 0.012);          // 피크 '딱' 소리
    d[s0 + i] += amp * x;
  }
}
// 공명으로 생긴 사인파 하나(천천히 커졌다 줄어듦)
function partial(d, f, amp, start, decay) {
  const s0 = Math.floor(start * sr);
  for (let i = s0; i < d.length; i++) { const t = (i - s0) / sr; d[i] += amp * (1 - Math.exp(-t * 4)) * Math.exp(-decay * t) * Math.sin(2 * Math.PI * f * t); }
}
function phoneMic(d, { hp = 120, lp = 9000, noise = 0.0015 } = {}) {
  for (let i = 0; i < d.length; i++) d[i] += noise * gauss();
  biquad(d, "hp", hp); biquad(d, "hp", hp);                      // 저음 손실(휴대폰 마이크)
  biquad(d, "lp", lp);
}

// 장면 만들기
function scene(name) {
  const len = Math.floor(sr * 3.6), d = new Float32Array(len);
  if (name === "guitarE2") {
    string(d, 82.41, { B: 0.00012, glide: 14, decay: 0.9 });
    // 다른 줄의 공명: E2의 4배음(330Hz)에 A줄의 3배음이, 6배음(494Hz)에 B줄의 2배음이 함께 울린다
    // (A줄·B줄이 몇 센트 어긋나 있으면 '맥놀이'가 생겨 측정값을 흔든다)
    partial(d, 330 * Math.pow(2, 3 / 1200), 0.012, 0.35, 0.5);
    partial(d, 493.9 * Math.pow(2, -4 / 1200), 0.008, 0.35, 0.5);
    phoneMic(d, { hp: 90 });
    return { d, mode: "guitar", tuning: "standard", truth: 82.41 * Math.sqrt(1 + 0.00012), string: 0, glide: 14, decay: 0.9 };
  }
  if (name === "bassE1") {
    string(d, 41.20, { B: 0.0003, glide: 10, decay: 0.7, amp: 0.4, pluckPos: 0.12 });
    partial(d, 165 * Math.pow(2, 2 / 1200), 0.015, 0.35, 0.4);   // A줄 3배음 공명(E1 4배음 164.8Hz와 맥놀이)
    phoneMic(d, { hp: 150 });                                     // 휴대폰 마이크: 41Hz는 거의 안 들림
    return { d, mode: "bass", tuning: "four", truth: 41.20 * Math.sqrt(1 + 0.0003), string: 0, glide: 10, decay: 0.7 };
  }
  if (name === "bassE1x") {                                      // 변형 시험용(global.__bassOpts)
    const o = global.__bassOpts || {};
    string(d, 41.20, { B: 0.0003, glide: 10, decay: 0.7, amp: o.lvl || 0.4, pluckPos: o.pp || 0.12 });
    partial(d, 165 * Math.pow(2, 2 / 1200), 0.015, 0.35, 0.4);
    phoneMic(d, { hp: o.hp || 150 });
    return { d, mode: "bass", tuning: "four", truth: 41.20 * Math.sqrt(1 + 0.0003), string: 0, glide: 10, decay: 0.7 };
  }
  if (name === "bassA1") {
    string(d, 55.0, { B: 0.0003, glide: 10, decay: 0.7, amp: 0.4, pluckPos: 0.12 });
    phoneMic(d, { hp: 150 });
    return { d, mode: "bass", tuning: "four", truth: 55 * Math.sqrt(1 + 0.0003), string: 1, glide: 10, decay: 0.7 };
  }
  if (name === "pianoA4") {                                       // 디지털 피아노: 안정된 소리
    string(d, 440, { B: 0, glide: 0, decay: 0.5, amp: 0.3 });
    phoneMic(d, { hp: 90 });
    return { d, mode: "chromatic", tuning: null, truth: 440, string: null };
  }
}

// 엔진(+화면 평활기) 채점
function run(name, opts = {}) {
  const { smooth = true, verbose = false } = opts;
  const sc = scene(name);
  const eng = new Tuner.PitchEngine({ sampleRate: sr, mode: sc.mode, tuning: sc.tuning });
  const sm = Tuner.CentsSmoother && smooth ? new Tuner.CentsSmoother() : null;
  const N = eng.frameSize, hop = 800;
  const shown = [], wrong = [], first = { t: null };
  // 진짜 음은 튕긴 직후 조금 높으므로(장력), '그 순간의 진짜 음' 대비 오차도 따로 본다
  for (let end = N; end <= sc.d.length; end += hop) {
    const t = end / sr, r = eng.process(sc.d.subarray(end - N, end), t);
    if (!r || r.silent) continue;
    const ts = t - 0.3;
    const okString = sc.string === null || (r.string && r.string.index === sc.string);
    if (!okString) { wrong.push(ts.toFixed(2) + ":" + (r.string ? r.string.name : "?") + Math.round(r.cents)); continue; }
    // 그 순간의 진짜 음(튕긴 직후 높아지는 만큼 포함). 분석 창 가운데 시각 기준
    const tc = (end - eng.frameSize / 2) / sr - 0.3, env = Math.exp(-(sc.decay || 0) * Math.max(0, tc));
    const inst = sc.truth * Math.pow(2, (sc.glide || 0) * env * env / 1200);
    const cents = 1200 * Math.log2(r.freq / (opts.instant ? inst : sc.truth));
    const disp = sm ? sm.update(cents, t) : cents;
    if (r.settling) continue;                                   // 튕긴 직후 '안정 중' 구간은 채점에서 뺌
    if (first.t === null && Math.abs(disp) < 3) first.t = ts;
    if (ts >= 0.6 && ts <= 2.6) shown.push(disp);
    if (verbose && ts < 0.5) console.log(ts.toFixed(3), cents.toFixed(1), disp.toFixed(1));
  }
  const mean = shown.reduce((a, b) => a + b, 0) / (shown.length || 1);
  const sd = Math.sqrt(shown.reduce((a, b) => a + (b - mean) ** 2, 0) / (shown.length || 1));
  // 프레임 사이 움직임(바늘이 얼마나 휙휙 움직이나): 이웃한 값 차이의 평균
  let jump = 0; for (let i = 1; i < shown.length; i++) jump += Math.abs(shown[i] - shown[i - 1]); jump /= Math.max(1, shown.length - 1);
  return { name, n: shown.length, mean: +mean.toFixed(2), sd: +sd.toFixed(2), jump: +jump.toFixed(2),
           wrongFrames: wrong.length, firstWithin3c: first.t === null ? null : +first.t.toFixed(3), wrongSample: wrong.slice(0, 4).join(" ") };
}
module.exports = { run, scene };
if (require.main === module) {
  for (const n of ["pianoA4", "guitarE2", "bassE1", "bassA1"]) console.log(JSON.stringify(run(n, { smooth: process.argv[2] !== "raw", instant: process.argv.includes("inst") })));
}
