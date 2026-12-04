// partials.js — 현악기의 '배음 구조'로 진짜 기음을 계산하는 도구 (화면을 건드리지 않는 순수 계산)
//
// 왜 필요한가?
//   현은 기음 f₁ 하나만 내는 게 아니라 2배·3배·4배… 소리(배음)를 함께 낸다.
//   그런데 실제 줄은 뻣뻣해서 배음이 정확한 정수배보다 조금씩 높다(비조화성):
//        fₖ = k · f₀ · √(1 + B·k²)        (B = 줄의 뻣뻣함, 기타 약 0.00005~0.0003)
//   휴대폰 마이크는 저음(기음)을 잘 못 받으므로 높은 배음 위주로 재게 되고,
//   그러면 '반복 주기'로만 재는 방법(YIN·자기상관)은 몇 센트 높게 읽는다.
//
// 해결(피아노 조율기에서 쓰는 방법):
//   ① 소리를 주파수별로 나눠(FFT) 배음 봉우리 k = 1, 2, 3 … 를 찾고
//   ② 같은 소리를 조금 늦게 한 번 더 나눠 '위상(각도)이 얼마나 돌았는지'로 각 배음의 주파수를
//      아주 정밀하게 구한 뒤(위상 보코더)
//   ③ 여러 배음을 위 공식에 한꺼번에 맞춰(최소제곱법) f₀와 B를 계산한다.
//      (fₖ/k)² = f₀² + f₀²·B · k²  → 가로축 k², 세로축 (fₖ/k)²인 '일차함수'의 직선 맞추기!
//   그러면 기음이 거의 안 들려도 배음들로 진짜 기음 f₁ = f₀·√(1+B)를 알 수 있다.
//
// 참고: 배음열 맞춤으로 옥타브를 가리는 아이디어는 saintmatthieu/guitar-tuner(MIT 라이선스)의
//       'harmonic fitting'에서 가져왔고, 비조화성(B) 모델은 이 앱에서 덧붙였다.
(() => {
  const T = (globalThis.Tuner = globalThis.Tuner || {});

  // ── FFT(고속 푸리에 변환): 소리를 '어떤 주파수가 얼마나 들어 있나'로 바꾼다 ──
  // 길이 n(2의 거듭제곱)의 복소수 배열 re, im을 제자리에서 바꾼다(반복형 기수-2 알고리즘)
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {            // 비트 뒤집기 순서로 재배열
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {          // 나비 연산
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < len / 2; j++) {
          const a = i + j, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  const nextPow2 = (n) => 1 << Math.ceil(Math.log2(n));
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // 각도를 −π~π로

  T.Partials = class {
    constructor() { this.cache = {}; this.B = {}; }

    // 길이·FFT 크기에 맞는 계산용 배열(매번 새로 만들지 않게 기억해 둠)
    bufs(L, nfft) {
      const key = L + ":" + nfft;
      if (!this.cache[key]) {
        const win = new Float64Array(L);
        for (let i = 0; i < L; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (L - 1)); // 한 창
        this.cache[key] = { win, r1: new Float64Array(nfft), i1: new Float64Array(nfft), r2: new Float64Array(nfft), i2: new Float64Array(nfft), mag: new Float64Array(nfft / 2) };
      }
      return this.cache[key];
    }

    // (fₖ/k)² = f₀² + f₀²·B·k² 에 직선 맞추기(가중 최소제곱). 가로축 x = k², 세로축 y = (fₖ/k)².
    //   기울기 ÷ y절편 = B. 큰 배음일수록 믿음(가중치 = 크기, 최대 50)
    fitLine(list, floor) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const q of list) {
        const x = q.k * q.k, y = (q.f / q.k) ** 2, w = Math.min(q.a / (floor * 5.6), 50);
        sw += w; sx += w * x; sy += w * y; sxx += w * x * x; sxy += w * x * y;
      }
      const den = sw * sxx - sx * sx;
      const slope = den > 0 ? (sw * sxy - sx * sy) / den : 0;
      const icpt = (sy - slope * sx) / sw;
      return { f0sq: icpt, B: icpt > 0 ? slope / icpt : 0 };
    }

    // buf: 소리 조각, sr: 샘플레이트, f0: 대략의 기음(YIN 결과), key: 줄 이름(B를 줄마다 기억)
    // 돌려주는 값: { f1, B, n, comb } 또는 null
    //   f1: 진짜 첫 배음(=기음) 주파수, B: 비조화 계수, n: 쓴 배음 수, comb: 배음 자리의 에너지 비율
    analyze(buf, sr, f0, key = "_") {
      const N = buf.length;
      const D = Math.max(64, Math.round(N / 4));           // 두 조각 사이 간격(샘플)
      const L = N - D;                                       // 각 조각 길이
      if (L < (sr / f0) * 3) return null;                    // 세 주기도 안 되면 배음 분리 불가
      const nfft = nextPow2(L) * 2;                          // 0을 덧대 두 배 길이로(촘촘한 눈금)
      const b = this.bufs(L, nfft);
      b.r1.fill(0); b.i1.fill(0); b.r2.fill(0); b.i2.fill(0);
      for (let i = 0; i < L; i++) { b.r1[i] = buf[i] * b.win[i]; b.r2[i] = buf[i + D] * b.win[i]; }
      fft(b.r1, b.i1); fft(b.r2, b.i2);
      for (let i = 0; i < nfft / 2; i++) b.mag[i] = Math.hypot(b.r2[i], b.i2[i]);

      const binHz = sr / nfft;
      // 잡음 수준: 찾는 범위 안 크기들을 줄 세웠을 때 아래쪽 1/8 값(배음이 촘촘한 저음에서도 바닥을 잘 잡도록)
      const hiBin = Math.min(nfft / 2 - 2, Math.floor(Math.min(f0 * 16 * 1.05, 5200) / binHz));
      const loBin = Math.max(2, Math.floor((f0 * 0.6) / binHz));
      const tmp = Array.from(b.mag.subarray(loBin, hiBin)).sort((x, y) => x - y);
      const floor = tmp[tmp.length >> 3] || 1e-12;            // 아래쪽 1/8 지점 = 배음 사이의 바닥 높이
      const peakMax = tmp[tmp.length - 1] || 0;

      // 줄마다 기억해 둔 B. 처음 값은 악기별 보통 수준(저음 현 0.0003, 기타·현악기 0.0001, 크로매틱 0)
      const prior = key.startsWith("chromatic") ? 0 : key.includes("bass") ? 0.0003 : 0.0001;
      const Bguess = this.B[key] ?? prior;
      let combE = 0, allE = 0;

      // 배음 봉우리 찾기: kMax번째 배음까지, B를 Bassume이라 보고 자리를 예상해 찾는다
      const collect = (kMax, Bassume, sumEnergy) => {
        const out = [];
        for (let k = 1; k <= kMax; k++) {
          const fk = k * f0 * Math.sqrt(1 + Bassume * k * k);
          if (fk > Math.min(sr * 0.45, 5000)) break;            // 5kHz 위는 마이크 잡음이 커서 쓰지 않음
          const c = fk / binHz, w = Math.max(2, (0.02 * k * f0) / binHz + 1.5);   // 찾을 폭
          let p = -1;
          for (let i = Math.max(2, Math.floor(c - w)); i <= Math.min(nfft / 2 - 2, Math.ceil(c + w)); i++) {
            if (b.mag[i] > b.mag[i - 1] && b.mag[i] >= b.mag[i + 1] && (p < 0 || b.mag[i] > b.mag[p])) p = i;
          }
          if (p < 0) continue;
          const a = b.mag[p];
          if (sumEnergy) combE += a * a;
          // 잡음보다 충분히 크고(약 15dB), 가장 큰 봉우리보다 40dB 이내인 것만 믿는다
          if (a < floor * 5.6 || a < peakMax * 0.01) continue;
          // ② 위상 보코더: 같은 칸 p의 두 조각 위상 차이로 정확한 주파수
          //    D샘플 동안 칸 중심 주파수라면 ω·D만큼 돌아야 하는데, 실제로는 조금 더/덜 돈다.
          //    그 '어긋난 각도 ÷ D'가 칸 중심에서 벗어난 만큼의 각속도.
          const om = (2 * Math.PI * p) / nfft;
          const ph1 = Math.atan2(b.i1[p], b.r1[p]), ph2 = Math.atan2(b.i2[p], b.r2[p]);
          const dev = wrap(ph2 - ph1 - om * D);
          const f = ((om + dev / D) * sr) / (2 * Math.PI);
          if (Math.abs(f - fk) > 0.04 * fk) continue;         // 엉뚱한 봉우리는 버림
          out.push({ k, f, a });
        }
        return out;
      };
      // 1단계: 낮은 배음 6개만으로 B를 먼저 어림한다(낮은 배음은 B가 틀려도 자리가 크게 안 어긋남)
      // 2단계: 그 B로 높은 배음(16번째까지)의 자리를 다시 예상해 찾는다 → 뻣뻣한 줄도 번호를 잘못 붙이지 않음
      let Bstart = Bguess;
      const low = collect(6, Bguess, false);
      if (low.length >= 4) {
        const r0 = this.fitLine(low, floor);
        if (r0.B >= 0 && r0.B < 0.008) Bstart = r0.B;
      }
      const pts = collect(16, Bstart, true);   // 찾은 배음들 {k, f, a}
      for (let i = loBin; i < hiBin; i++) allE += b.mag[i] * b.mag[i];
      if (pts.length < 2) return pts.length === 1 && pts[0].k === 1 ? { f1: pts[0].f, B: Bguess, n: 1, comb: combE / (allE || 1) } : null;

      // ③ (fₖ/k)² = f₀² + f₀²B·k² 에 직선 맞추기(가중 최소제곱) — fitLine 참고
      const fit = (list) => this.fitLine(list, floor);
      let r = fit(pts);
      // 이상한 점(다른 줄의 공명 등) 하나를 빼고 다시 맞추기: 가장 많이 어긋난 점 제거(1회)
      if (pts.length >= 4) {
        const f0 = Math.sqrt(Math.max(r.f0sq, 1e-9));
        let worst = -1, wErr = 0;
        pts.forEach((q, i) => {
          const pred = q.k * f0 * Math.sqrt(1 + Math.max(0, r.B) * q.k * q.k);
          const e = Math.abs(1200 * Math.log2(q.f / pred));
          if (e > wErr) { wErr = e; worst = i; }
        });
        if (wErr > 4) { pts.splice(worst, 1); r = fit(pts); }
      }
      // B는 한 번 재면 흔들리므로 줄마다 '천천히 학습'한다(믿을 만할 때만: 배음 4개 이상, 0 ≤ B < 0.003).
      const good = r.B >= 0 && r.B < 0.008 && pts.length >= 4;
      if (good) this.B[key] = Bguess + (r.B - Bguess) * 0.25;
      // 이번에 잰 B가 믿을 만하면(배음 6개 이상) 학습값과 반반 섞어 바로 반영
      const Bs = good && pts.length >= 6 ? 0.5 * this.B[key] + 0.5 * r.B : (this.B[key] ?? Bguess);
      // 기음 계산: 학습한 B로 각 배음을 '기음 자리로 되돌린 값' fₖ ÷ (k·√(1+B·k²))의 가중 평균.
      //   직선의 y절편을 쓰는 것보다 훨씬 안정적이다(멀리 늘여 그리면 작은 오차가 커지므로).
      //   낮은 배음일수록 B의 영향을 덜 받으니 더 믿는다(가중치 = 크기 ÷ k).
      let sw = 0, sum = 0;
      for (const q of pts) {
        const w = q.a / q.k;
        sw += w; sum += w * (q.f / (q.k * Math.sqrt(1 + Bs * q.k * q.k)));
      }
      const f0fit = sum / sw;
      return { f1: f0fit * Math.sqrt(1 + Bs), B: Bs, n: pts.length, comb: combE / (allE || 1) };
    }
  };
  T.Partials.fft = fft;
})();
