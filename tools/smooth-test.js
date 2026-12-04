// tools/smooth-test.js — 바늘 평활기 시험: 떨림은 줄이고, 페그를 돌릴 때는 늦지 않은지
global.window = global; require("../js/smoothing.js");
let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
function trial(preset) {
  const sm = preset ? new Tuner.CentsSmoother(preset) : null, dt = 1 / 60;
  const steady = [], lag = [];
  // ① 0~3초: 실제 음 +6센트에서 가만히(떨림 ±2센트, 가끔 ±8센트 튐)
  // ② 3~4초: 페그를 돌려 +6 → −14센트로 1초 동안 내려감, 그 뒤 −14에서 가만히
  for (let i = 0; i < 300; i++) {
    const t = i * dt;
    const truth = t < 3 ? 6 : t < 4 ? 6 - 20 * (t - 3) : -14;
    let x = truth + 2 * g(); if (rnd() < 0.04) x += (rnd() < 0.5 ? -8 : 8);
    const y = sm ? sm.update(x, t) : x;
    if (t > 1 && t < 3) steady.push(y);
    if (t >= 3 && t < 4.6) lag.push([t, truth, y]);
  }
  const m = steady.reduce((a, b) => a + b, 0) / steady.length;
  const sd = Math.sqrt(steady.reduce((a, b) => a + (b - m) ** 2, 0) / steady.length);
  let mv = 0; for (let i = 1; i < steady.length; i++) mv += Math.abs(steady[i] - steady[i - 1]);
  // 페그를 돌린 뒤 −14센트에 '±1센트 안'으로 들어오기까지 걸린 시간(4초 기준)
  const settle = lag.find(([t, , y]) => t >= 4 && Math.abs(y + 14) < 1);
  // 내려가는 동안 얼마나 뒤처졌나(센트)
  const behind = lag.filter(([t]) => t > 3.3 && t < 4).map(([, tr, y]) => y - tr);
  return { preset: preset || "평활 없음", 떨림sd: +sd.toFixed(2), 프레임당움직임: +(mv / steady.length).toFixed(2),
           돌릴때뒤처짐: +(behind.reduce((a, b) => a + b, 0) / behind.length).toFixed(1),
           목표도달: settle ? +(settle[0] - 4).toFixed(2) + "초" : "미도달" };
}
for (const p of [null, "fast", "normal", "smooth"]) console.log(JSON.stringify(trial(p)));
