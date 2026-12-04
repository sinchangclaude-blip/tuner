// pitch-engine.js — 소리 조각(숫자 배열)을 받아 "몇 Hz인지, 무슨 음인지, 몇 센트 틀렸는지"를 돌려주는 엔진
//
// ★ 이 파일은 화면(DOM)을 전혀 건드리지 않는다. 숫자를 넣으면 숫자가 나올 뿐이다.
//   그래서 index.html에서도, test.html에서도, 나중에 Web Worker에서도 똑같이 쓸 수 있다.
//
// 쓰는 법
//   const eng = new Tuner.PitchEngine({ sampleRate: 48000, mode: "guitar", tuning: "standard" });
//   const r = eng.process(소리조각, 지금시각초);   // 소리조각 길이 = eng.frameSize
//   r → { freq, note, octave, cents, string, confidence, silent, outOfRange }
(() => {
  const T = (globalThis.Tuner = globalThis.Tuner || {});
  const NM = T.NoteMath;

  // ────────────────────────────────────────────────────────────
  // 1. YIN 알고리즘 — "소리가 몇 샘플마다 되풀이되나(주기)"를 찾는다
  // ────────────────────────────────────────────────────────────
  // 아이디어: 소리 조각을 τ(타우)칸 밀어서 원래 조각과 겹쳐 본다.
  //   정확히 한 주기만큼 밀면 두 조각이 거의 똑같아서 '차이'가 0에 가깝다.
  //   그래서 차이가 가장 먼저 크게 줄어드는 τ가 주기이고, 주파수 = 샘플레이트 ÷ 주기.
  //
  // buf: 소리 조각, sr: 1초에 몇 개 샘플인지, minHz~maxHz: 찾을 범위, threshold: 문턱(작을수록 엄격)
  // work: 계산용 빈 배열(매번 새로 만들지 않으려고 밖에서 받아 씀)
  // fullScan = true면 골짜기를 찾은 뒤에도 끝(tauMax)까지 계산해 둔다(2배·3배 주기 후보를 비교하려고)
  function yin(buf, sr, minHz, maxHz, threshold, work, fullScan = false) {
    const N = buf.length;
    const tauMin = Math.max(2, Math.floor(sr / maxHz));       // 가장 높은 음의 주기
    const tauMax = Math.min(Math.ceil(sr / minHz), Math.floor(N / 2)); // 가장 낮은 음의 주기
    const W = N - tauMax;                                     // 겹쳐 볼 길이
    const d = work.d, dn = work.dn;                           // d: 차이, dn: 정규화한 차이

    dn[0] = 1;
    let runningSum = 0;   // 지금까지 나온 차이들의 합(평균을 내려고)
    let found = -1;       // 찾은 주기(정수)
    let inValley = false; // 지금 '문턱 아래 골짜기' 안을 지나는 중인가
    let valleyDone = false; // 첫 골짜기를 다 지나갔나

    for (let tau = 1; tau <= tauMax; tau++) {
      // ① 차이 함수: τ만큼 민 조각과의 차이를 제곱해서 모두 더한다
      //    (빼면 음수도 나오니까 제곱해서 모두 양수로 만든다)
      let sum = 0;
      for (let j = 0; j < W; j++) {
        const diff = buf[j] - buf[j + tau];
        sum += diff * diff;
      }
      d[tau] = sum;

      // ② 정규화: '지금까지 평균 차이'로 나눈다 → 소리 크기와 상관없이 0~1 근처 값이 된다
      //    이걸 해야 τ가 아주 작을 때(거의 안 밀었을 때) 차이가 작은 걸 주기로 착각하지 않는다
      runningSum += sum;
      dn[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;

      // ③ 문턱 아래로 '처음' 내려간 골짜기를 찾는다.
      //    전체에서 가장 깊은 골짜기가 아니라 처음 나오는 충분히 깊은 골짜기를 고르는 게 핵심!
      //    (2주기, 3주기 밀어도 차이가 작아서, 가장 깊은 것을 고르면 한 옥타브 낮게 착각한다)
      //    그 골짜기 '안에서는' 가장 낮은 점을 바닥으로 고른다.
      //    (잡음이 있으면 골짜기 바닥이 울퉁불퉁해서, 처음 만난 작은 홈을 바닥으로 착각하기 쉽다)
      if (tau >= tauMin && !valleyDone) {
        if (dn[tau] < threshold) {
          if (tau === tauMin) return null; // 찾을 범위 시작부터 골짜기 = 범위보다 높은 음 → 모름
          // 바닥 고르기는 정규화 전 차이(d)로 한다. 정규화(dn)는 τ가 클수록 값을 살짝 기울여서
          // 잡음이 섞이면 바닥이 한 칸 밀릴 수 있기 때문
          if (found < 0 || d[tau] < d[found]) found = tau;
          inValley = true;
        } else if (inValley) {
          valleyDone = true;              // 첫 골짜기를 빠져나옴 → 이 골짜기로 확정
          if (!fullScan) break;           // 더 긴 τ는 계산할 필요 없음(계산 절약)
        }
      }
    }

    let confident = true;
    if (found < 0) {
      // 문턱 아래 골짜기가 없으면 가장 깊은 곳을 고르되 '자신 없음'으로 표시
      confident = false;
      let best = tauMin;
      for (let tau = tauMin + 1; tau < tauMax; tau++) if (dn[tau] < dn[best]) best = tau;
      found = best;
    }
    if (found <= 1 || found + 1 > tauMax) return null;

    // 범위보다 높은 음 막기: 주기의 '절반'에서도 골짜기가 깊으면 진짜 주기는 그 절반이다.
    // 그런데 절반이 찾을 범위(tauMin) 밖이면 → 너무 높은 음이라 '모름'으로 처리
    // (예: 2500Hz를 크로매틱(최대 2100Hz)으로 들으면 1250Hz로 착각하는 것을 막는다)
    const half = Math.round(found / 2);
    if (half < tauMin && half >= 2 && Math.min(dn[half - 1], dn[half], dn[half + 1]) < threshold) return null;

    // ④ 포물선 보간: 샘플은 띄엄띄엄 있어서 진짜 바닥은 칸과 칸 '사이'에 있을 수 있다.
    //    바닥 칸과 양옆 칸, 점 3개를 지나는 포물선(y = ax² + bx + c)을 그려서
    //    포물선의 꼭짓점 위치를 진짜 바닥으로 삼는다. (중3 이차함수의 꼭짓점!)
    //    꼭짓점까지 옮길 거리 = (왼쪽 − 오른쪽) ÷ (2 × (왼쪽 − 2×가운데 + 오른쪽))
    const a = d[found - 1], b = d[found], c = d[found + 1];
    const denom = a - 2 * b + c;
    const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    const period = found + Math.max(-1, Math.min(1, shift));

    return {
      freq: sr / period,                                     // 주파수 = 1초 ÷ 한 주기 시간
      confidence: Math.max(0, Math.min(1, 1 - dn[found])),   // 골짜기가 깊을수록 1에 가까움
      confident,
      tau: found, tauMax, dnAt: (t) => Math.min(dn[t - 1] ?? 9, dn[t], dn[t + 1] ?? 9) // 후보 비교용
    };
  }

  // ────────────────────────────────────────────────────────────
  // 2. 다운샘플링 — 베이스용: 4개 샘플을 1개로 줄인다
  // ────────────────────────────────────────────────────────────
  // 그냥 4개 중 1개만 고르면, 높은 소리가 낮은 소리인 척 섞여 들어온다(에일리어싱).
  // 그래서 먼저 '높은 소리를 걸러 내는 체(저역 통과 필터)'를 통과시킨 뒤 고른다.
  function makeLowpass(factor, taps = 33) {
    const fc = 0.4 / factor;          // 남길 최대 주파수(줄인 뒤 한계의 80%)
    const h = new Float32Array(taps);
    const mid = (taps - 1) / 2;
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - mid;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)); // 해밍 창: 체의 가장자리를 부드럽게
      h[i] = sinc * win;
      sum += h[i];
    }
    for (let i = 0; i < taps; i++) h[i] /= sum; // 전체 합 = 1 → 소리 크기가 그대로
    return h;
  }
  function downsample(buf, factor, h, out) {
    const taps = h.length;
    const M = Math.floor((buf.length - taps) / factor) + 1;
    for (let k = 0; k < M; k++) {
      let s = 0;
      const base = k * factor;
      for (let i = 0; i < taps; i++) s += h[i] * buf[base + i]; // 주변 샘플에 가중치를 곱해 더하기
      out[k] = s;
    }
    return out.subarray(0, M);
  }

  // ────────────────────────────────────────────────────────────
  // 2-2. 기음만 남겨 다시 재기(정밀 보정)
  // ────────────────────────────────────────────────────────────
  // 문제: 실제 줄은 높은 배음(2배, 3배, … 소리)일수록 정확한 정수배보다 조금씩 '높다'(비조화성).
  //   YIN은 소리 전체의 반복 주기를 재므로 높은 배음에 끌려 음이 높게 나온다.
  //   튕긴 직후엔 높은 배음이 많아 더 높고, 배음이 사라지면서 값이 내려간다 → 바늘이 흔들린다.
  // 해결: 1차로 찾은 음의 1.5배 위로는 걸러 내서(저역 통과 필터) 기음 위주로 만든 뒤,
  //   1차 주기 근처(±15%)만 다시 찾는다. 범위가 좁아서 계산도 적다.

  // 2차 저역 통과 필터(바이쿼드) 계수 — 오디오 공학에서 널리 쓰는 공식
  function biquadLP(fc, sr) {
    const w = (2 * Math.PI * fc) / sr, cw = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
    const a0 = 1 + al;
    return { b0: (1 - cw) / 2 / a0, b1: (1 - cw) / a0, b2: (1 - cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - al) / a0 };
  }
  // 필터를 두 번 연달아 통과(더 가파르게 거름)
  function lowpass2(src, out, fc, sr) {
    const c = biquadLP(fc, sr);
    out.set(src);
    for (let pass = 0; pass < 2; pass++) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < src.length; i++) {
        const x = out[i];
        const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        out[i] = y;
      }
    }
    return out.subarray(0, src.length);
  }
  // 걸러 낸 소리에서 주기 period 근처만 다시 재기
  function refine(buf, sr, period, skip) {
    const lo = Math.max(2, Math.floor(period * 0.85)), hi = Math.ceil(period * 1.15) + 1;
    const x = buf.subarray(skip);              // 필터가 막 켜진 앞부분(출렁임)은 버린다
    const W = x.length - hi;
    if (W < period) return null;               // 남은 조각이 한 주기보다 짧으면 보정 안 함
    let best = -1, bestD = Infinity;
    const d = new Float64Array(hi + 2);
    for (let tau = lo - 1; tau <= hi; tau++) {
      let s = 0;
      for (let j = 0; j < W; j++) { const df = x[j] - x[j + tau]; s += df * df; }
      d[tau] = s;
    }
    for (let tau = lo; tau < hi; tau++) if (d[tau] < bestD) { bestD = d[tau]; best = tau; }
    if (best <= lo - 1 || best >= hi) return null;
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c;
    return best + (den !== 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / den)) : 0);
  }

  // 소리 크기(RMS): 각 샘플을 제곱해 평균 내고 제곱근 → '평균적인 세기'
  function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  // 중앙값: 숫자들을 줄 세웠을 때 한가운데 값. 튀는 값 하나에 흔들리지 않는다
  // 예) 82.4, 82.5, 164.9(튐), 82.4, 82.3 → 줄 세우면 82.3, 82.4, 82.4, 82.5, 164.9 → 82.4
  function median(arr) {
    const s = arr.slice().sort((x, y) => x - y);
    const m = s.length >> 1;
    return s[(s.length - 1) >> 1]; // 짝수 개면 가운데 둘 중 아래 값(두 값의 평균은 '없던 값'이라 쓰지 않음)
  }

  // ────────────────────────────────────────────────────────────
  // 3. PitchEngine — 위 도구들을 묶고, 떨림 제거·줄 인식까지 하는 본체
  // ────────────────────────────────────────────────────────────
  T.PitchEngine = class {
    constructor({ sampleRate, mode = "guitar", tuning, a4 = 440 } = {}) {
      this.sampleRate = sampleRate;
      this.a4 = a4;
      this.opts = {
        yinThreshold: 0.15,    // YIN 문턱(SPEC 후보값)
        silenceDb: -50,        // 이보다 작으면 '소리 없음'(dBFS)
        medianSize: 5,         // 중앙값 필터 칸 수
        rangeCents: 600,       // 가장 낮은/높은 줄에서 이만큼 벗어나면 '범위 밖'
        octaveCents: 50,       // 2배·1/2배 '근처'로 볼 폭
        switchFrames: 3,       // 줄을 바꾸려면 연속 몇 번 가장 가까워야 하나
        settleSec: 0.35        // 튕긴 직후 '안정 중'으로 보는 시간(초)
      };
      this.setMode(mode, tuning);
    }

    // 모드·튜닝 바꾸기: 분석 창, 다운샘플링, 찾을 주파수 범위를 다시 정한다
    setMode(mode, tuning) {
      const M = T.MODES[mode];
      this.mode = mode;
      this.tuning = tuning || (M.tunings ? Object.keys(M.tunings)[0] : null);
      this.strings = M.tunings ? M.tunings[this.tuning] : null;
      const ov = (M.lowOverride && M.lowOverride[this.tuning]) || {};
      this.windowSize = ov.windowSize || M.windowSize;   // YIN이 분석하는 샘플 수(기타 2048, 베이스 8192)
      // 정밀 보정용으로는 조금 더 긴 조각을 받는다(최소 4096).
      // 기타 저음(E2 = 한 주기 582샘플)은 2048 안에 3주기 남짓뿐이라, 필터 출렁임을 버리고 나면 잴 게 모자라기 때문
      this.frameSize = Math.max(this.windowSize, 4096);  // ★ 엔진에 넣어 줄 샘플 수
      this.factor = ov.downsample || M.downsample || 1;  // 몇 개를 1개로 줄일지
      const fixedMin = ov.minHz || M.minHz;
      this.lowpass = this.factor > 1 ? makeLowpass(this.factor) : null;
      this.dsBuf = new Float32Array(this.frameSize);
      this.lpBuf = new Float32Array(this.frameSize);
      this.preBuf = new Float32Array(this.frameSize);
      this.partials = this.partials || new T.Partials();
      this.work = { d: new Float64Array(this.windowSize), dn: new Float64Array(this.windowSize) };
      this.updateRange(fixedMin, M.maxHz);
      this.lockString(null);
      this.reset();
    }

    setA4(a4) { this.a4 = a4; this.updateRange(); this.reset(); } // 기준이 바뀌면 옛 값은 버린다

    // 찾을 범위: 줄이 있는 모드는 '가장 낮은 줄 − 600센트 ~ 가장 높은 줄 + 600센트'
    // 범위를 좁혀 두면 엉뚱한 배음(2배·3배 소리)을 처음부터 덜 고른다(옥타브 착오 방지 ①)
    updateRange(fixedMin = this.fixedMin, fixedMax = this.fixedMax) {
      this.fixedMin = fixedMin; this.fixedMax = fixedMax;
      if (this.strings) {
        const hz = this.strings.map((s) => NM.midiToHz(s.midi, this.a4));
        this.targets = hz;
        const spread = Math.pow(2, this.opts.rangeCents / 1200);
        this.minHz = fixedMin ? Math.min(fixedMin, Math.min(...hz) / spread) : Math.min(...hz) / spread;
        this.maxHz = Math.max(...hz) * spread;
      } else {
        this.targets = null;
        this.minHz = fixedMin || 50;
        this.maxHz = fixedMax || 2100;
      }
    }

    // 가장 가까운 줄 번호(센트 거리)
    nearestString(f) {
      let best = 0, bd = Infinity;
      this.targets.forEach((t, i) => { const d = Math.abs(NM.centsBetween(f, t)); if (d < bd) { bd = d; best = i; } });
      return best;
    }

    // 페그를 눌러 줄을 고정(index) / 풀기(null)
    lockString(index) { this.locked = index; }

    reset() {
      this.history = [];       // 중앙값 필터용 최근 주파수들
      this.jumpCount = 0;      // 크게 튄 값이 연속 몇 번 나왔나
      this.lastVoiced = -1;    // 마지막으로 소리가 제대로 잡힌 시각(초)
      this.curString = null;   // 지금 인식한 줄
      this.candString = null;  // 바꿀까 고민 중인 줄
      this.candCount = 0;
      this.last = null;        // 마지막으로 보낸 결과(소리 없을 때 유지용)
      this.silentSince = null;
    }

    // ★ 본체: 소리 조각 하나를 받아 결과를 돌려준다. timeSec은 '지금 시각(초)'(없어도 됨)
    process(input, timeSec = 0) {
      // input은 frameSize개(긴 조각). YIN은 그중 '가장 최근 windowSize개'만 쓴다
      const frame = input.length > this.windowSize ? input.subarray(input.length - this.windowSize) : input;
      // ① 너무 작은 소리면 계산하지 않고 마지막 값 유지
      const level = rms(frame);
      const db = 20 * Math.log10(level + 1e-12);
      this.lastDb = db; // 화면의 입력 레벨 막대용
      if (db < this.opts.silenceDb) return this.hold(timeSec, db);

      // 새로 튕긴 순간 찾기: 소리가 '느리게 따라가는 평균'보다 9dB 넘게 갑자기 커지면 = 튕김
      // 줄은 튕긴 직후 크게 떨려서 실제로 몇 센트 높게 운다(장력이 잠깐 커짐).
      // 그래서 튕긴 뒤 settleSec(0.35초) 동안은 '안정 중'으로 표시하고 맞음 판정에서 뺀다.
      // (정말 조용했다가 다시 소리가 난 경우도 새로 튕김. '자신 없는 프레임' 하나로는 튕김으로 보지 않음)
      if (this.slowDb === undefined || db - this.slowDb > 9 || this.wasSilent) this.onsetAt = timeSec;
      this.wasSilent = false;
      this.slowDb = this.slowDb === undefined ? db : this.slowDb + (db - this.slowDb) * 0.08;

      // ①-1 막 튕긴 순간: 조각 앞쪽은 아직 조용하고 뒤쪽만 소리가 있다(끝 1/4이 앞 1/4의 2배 넘음).
      //      반쯤 빈 조각으로 재면 음이 크게 틀리므로(실험에서 +27센트) 한두 프레임 기다린다.
      {
        const q0 = frame.length >> 2;
        if (rms(frame.subarray(frame.length - q0)) > 2 * rms(frame.subarray(0, q0))) {
          return this.last ? Object.assign({}, this.last, { held: true }) : null;
        }
      }

      // ①-2 소리가 조각 안에서 급하게 줄어드는 중이면(1초에 30dB보다 빨리 작아짐)
      //      크기가 변하는 조각은 주기가 틀어져 보인다. 이때는 새로 계산하지 않고 직전 결과를 유지.
      //      (보통 기타·베이스 줄은 1초에 5~20dB쯤 줄어서 여기에 걸리지 않는다)
      const q = frame.length >> 2;
      const span = (frame.length * 0.75) / this.sampleRate;          // 앞 1/4과 끝 1/4 사이 시간(초)
      const minRatio = Math.pow(10, (-30 * span) / 20);              // 30dB/초로 줄었을 때의 비율
      if (this.last && rms(frame.subarray(frame.length - q)) < minRatio * rms(frame.subarray(0, q))) {
        return Object.assign({}, this.last, { held: true });
      }

      // ② 베이스면 4배 줄이기 (8192개 → 약 2048개, 1초에 48000개 → 12000개)
      let buf = frame, sr = this.sampleRate;
      if (this.factor > 1) {
        buf = downsample(frame, this.factor, this.lowpass, this.dsBuf);
        sr = this.sampleRate / this.factor;
      }

      // ②-2 베이스·콘트라베이스: 가장 높은 줄의 3배 위 소리는 걸러 낸다.
      //      베이스 줄의 높은 배음은 정수배에서 많이 벗어나(비조화성) '반복 모양'을 흐트러뜨리고,
      //      휴대폰 마이크는 41Hz 기음을 거의 못 받아서 높은 배음이 소리를 지배하기 쉽다.
      //      낮은 배음(2~6배)만 남기면 기음이 약해도 반복 주기(= 기음의 주기)가 또렷해진다.
      const dsRaw = buf;   // 거르기 전 소리(배음 분석용으로 따로 둠)
      if (this.factor > 1 && this.strings) {
        const fcPre = Math.min(3 * Math.max(...this.targets), sr * 0.4);
        const lp = lowpass2(buf, this.preBuf, fcPre, sr);
        buf = lp.subarray(Math.min(200, lp.length >> 3));   // 필터가 막 켜진 앞부분은 버림
      }

      // ③ YIN으로 주파수 찾기
      //    줄이 있는 모드는 끝까지 계산해 두고(아래 ③-1에서 2배·3배 주기 후보를 비교), 문턱을 조금 너그럽게
      const strung = !!this.strings;
      const y = yin(buf, sr, this.minHz, this.maxHz, strung ? 0.2 : this.opts.yinThreshold, this.work, strung);
      if (!y) return this.hold(timeSec, db, false);

      // ③-1 '기음이 약한' 소리 바로잡기(줄이 있는 모드)
      //    휴대폰 마이크가 저음을 못 받으면, YIN이 기음 대신 2배·3배 소리의 주기를 고를 수 있다
      //    (베이스 E1=41Hz를 82Hz로 → 'D현 +200센트' 같은 엉뚱한 음).
      //    그래서 주기의 2배·3배(= 주파수 ½·⅓)도 후보로 두고,
      //    '그 후보가 줄 음과 잘 맞고(100센트 안) + 원래 값은 어느 줄과도 멀며(150센트 밖)
      //     + 반복 정도도 비슷할 때'만 후보로 바꾼다.
      if (strung && y.tau) {
        const dist = (f) => Math.min(...this.targets.map((t) => Math.abs(NM.centsBetween(f, t))));
        let pick = { k: 1, f: y.freq, dn: y.dnAt(y.tau), dist: dist(y.freq) };
        for (const k of [2, 3]) {
          const tk = Math.round(y.tau * k);
          if (tk + 1 > y.tauMax) break;
          const dnk = y.dnAt(tk), fk = y.freq / k, dk = dist(fk);
          if (dk < 100 && pick.dist > 150 && dnk <= pick.dn + 0.12) pick = { k, f: fk, dn: dnk, dist: dk };
        }
        if (pick.k > 1) { y.freq = pick.f; y.confidence = Math.max(0, 1 - pick.dn); }
        // 문턱 아래 골짜기는 없었지만(자신 없음) 반복이 꽤 뚜렷하고 줄 음 가까이면 받아들인다
        if (!y.confident && pick.dn < 0.35 && dist(y.freq) < 100) y.confident = true;
      }
      if (!y.confident) return this.hold(timeSec, db, false);

      // ③-2 기음만 남겨 정밀 보정(위 2-2 설명). 실패하면 1차 값을 그대로 쓴다
      // 긴 조각 준비(베이스는 이미 8192라 그대로). 단, 막 튕긴 순간이라 긴 조각 앞쪽이 조용하면
      // 조용한 부분이 섞이지 않게 짧은 조각만 쓴다
      let longBuf = buf;
      if (this.factor === 1 && input.length > frame.length) {
        const q4 = input.length >> 2;
        if (rms(input.subarray(0, q4)) > 0.5 * rms(input.subarray(input.length - q4))) longBuf = input;
      }
      // ③-3 ★ 배음 구조로 진짜 기음 계산(partials.js)
      //      여러 배음을 fₖ = k·f₀·√(1+Bk²) 에 맞춰 기음을 구한다 → 기음이 약해도, 줄이 뻣뻣해도 정확.
      //      배음을 3개 이상 찾았고, 1차 값과 40센트 안으로 비슷할 때만 쓴다(엉뚱한 값 방지).
      const pbuf = this.factor > 1 ? dsRaw : longBuf;
      // B는 '악기·튜닝·줄 음'마다 따로 기억한다(바이올린 G현과 첼로 C현이 섞이지 않게)
      const pkey = this.strings
        ? `${this.mode}:${this.tuning}:${this.strings[this.nearestString(y.freq)].midi}`
        : `chromatic:${Math.round(NM.hzToMidi(y.freq, this.a4))}`;
      const pa = this.partials.analyze(pbuf, sr, y.freq, pkey);
      this.lastPartials = pa;
      if (pa && pa.n >= 3 && Math.abs(NM.centsBetween(pa.f1, y.freq)) < 40) {
        y.freq = pa.f1;
        y.byPartials = true;
      }

      // (배음 계산이 안 될 때의 예비) 거를 높이(fc): 기본은 기음의 1.5배(기음만 남김).
      // 휴대폰 마이크가 저음을 못 받아 기음이 거의 없으면, 걸러 낸 소리가 텅 비어 잴 수가 없다.
      // 그럴 땐 2.5배(기음+2배음)로 넓히고, 그래도 비면 보정을 건너뛴다(1차 값 사용).
      const period1 = sr / y.freq;
      const f1 = y.freq; let p2 = null, used = 0;
      const whole = rms(longBuf);
      for (const mult of (y.byPartials ? [] : [1.5, 2.5])) {
        const fc = Math.min(y.freq * mult, sr * 0.45);
        const skip = Math.round((4 * sr) / fc);   // 필터가 켜진 직후 출렁이는 앞부분(필터 진동 4번쯤)은 버림
        if (longBuf.length - skip - period1 * 1.15 < period1 * 2) break;   // 남은 길이가 두 주기보다 짧으면 포기
        const lp = lowpass2(longBuf, this.lpBuf, fc, sr);
        if (rms(lp.subarray(skip)) < 0.04 * whole) continue;              // 기음이 너무 약함(잡음 수준) → 더 넓게
        p2 = refine(lp, sr, period1, skip);
        used = mult;
        break;
      }
      if (p2) y.freq = sr / p2;
      if (this.debug) this.dbg = { f1, f2: p2 ? sr / p2 : null, ratio: used };

      // 소리가 0.3초 넘게 끊겼다가 다시 났으면 = 새로 튕김 → 옛 기록을 지우고 새로 시작
      if (this.lastVoiced >= 0 && timeSec - this.lastVoiced > 0.3) { this.history = []; this.jumpCount = 0; }
      this.lastVoiced = timeSec;

      // ④ 튀는 값 막기(옥타브 착오 방지 ②):
      //    지금까지 값에서 반음(100센트) 넘게 '갑자기' 바뀌면 바로 믿지 않는다.
      //    - 정확히 2배·1/2배 근처(옥타브 튐)면 연속 3번
      //    - 그 밖의 큰 변화(다른 줄을 튕김)면 연속 2번 나와야 진짜로 바뀐 것으로 인정
      //    그 전까지는 이번 값을 버리고 직전 결과를 그대로 보낸다.
      if (this.history.length) {
        const diff = NM.centsBetween(y.freq, median(this.history));
        if (Math.abs(diff) > 100) {
          const isOctave = Math.abs(Math.abs(diff) - 1200) < this.opts.octaveCents;
          const need = isOctave ? this.opts.switchFrames : 2;
          // 바뀐 값끼리도 서로 비슷해야 '연속'으로 센다(제각각 튀는 잡음은 계속 버려짐)
          if (this.jumpFreq && Math.abs(NM.centsBetween(y.freq, this.jumpFreq)) < 50) this.jumpCount++;
          else this.jumpCount = 1;
          this.jumpFreq = y.freq;
          if (this.jumpCount < need) return this.last;
          this.history = [];                 // 진짜로 바뀜 → 필터를 비우고 새 값으로 시작
        }
      }
      this.jumpCount = 0; this.jumpFreq = 0;

      // ④-2 새로 튕긴 첫 값은 바로 믿지 않는다: 튕기는 순간의 '딱' 소리(잡음)가 섞여 음이 높게 나오기 쉽다.
      //      비슷한 값(10센트 이내)이 두 번 연속 나와야 첫 값으로 인정한다
      if (!this.history.length) {
        const ok = this.firstFreq && Math.abs(NM.centsBetween(y.freq, this.firstFreq)) < 10;
        this.firstFreq = y.freq;
        if (!ok) return this.last ? Object.assign({}, this.last, { held: true }) : null;
      }
      this.firstFreq = 0;

      // ⑤ 중앙값 필터: 최근 5개 중 가운데 값 → 떨림·튀는 값 제거
      this.history.push(y.freq);
      if (this.history.length > this.opts.medianSize) this.history.shift();
      const freq = median(this.history);

      // ⑥ 사람 말로 바꾸기. 줄이 바뀌는 중(확인 대기)이면 직전 결과를 유지
      const out = this.describe(freq, y.confidence, db);
      if (!out) return this.last;
      this.silentSince = null;
      out.settling = timeSec - (this.onsetAt ?? -9) < this.opts.settleSec;   // 튕긴 직후 안정 중인가
      this.last = out;
      return this.last;
    }

    // 소리가 없을 때: 마지막 결과를 그대로 돌려주되 silent 표시를 붙인다
    // clear: 정말 조용할 때만 기록을 지운다. '자신 없는 한 프레임' 때문에 지우면
    //        바로 다음의 옥타브 착오 값을 막을 기준이 사라지기 때문
    hold(timeSec, db, clear = true) {
      if (this.silentSince === null) this.silentSince = timeSec;
      if (clear) { this.history = []; this.jumpCount = 0; this.wasSilent = true; }
      if (!this.last) return null;
      return Object.assign({}, this.last, {
        silent: true,
        silentSec: timeSec - this.silentSince, // 소리가 끊긴 지 몇 초 됐는지(화면이 흐리게 할 때 씀)
        db
      });
    }

    // 주파수를 사람 말로 바꾸기: 음이름·옥타브·센트·줄
    describe(freq, confidence, db) {
      const base = { freq, confidence, silent: false, silentSec: 0, outOfRange: false, db };

      // 크로매틱: 가장 가까운 반음 기준
      if (!this.strings) {
        const n = NM.hzToMidi(freq, this.a4);
        const midi = Math.round(n);
        const { note, octave } = NM.midiToName(midi);
        return Object.assign(base, { note, octave, cents: 100 * (n - midi), string: null, midi });
      }

      // 기타·베이스·현악기: 줄 기준
      const lowest = Math.min(...this.targets), highest = Math.max(...this.targets);
      const limit = this.opts.rangeCents;
      if (NM.centsBetween(freq, lowest) < -limit || NM.centsBetween(freq, highest) > limit) {
        base.outOfRange = true; // 범위 밖: 줄은 바꾸지 않는다
      }

      let idx;
      let f = freq;
      if (this.locked !== null) {
        // 줄 고정 중: 그 줄만 본다. 2배·1/2배 근처면 옥타브를 접어서(÷2, ×2) 판정
        idx = this.locked;
        const c = NM.centsBetween(f, this.targets[idx]);
        if (Math.abs(c - 1200) < this.opts.octaveCents) f /= 2;
        else if (Math.abs(c + 1200) < this.opts.octaveCents) f *= 2;
      } else {
        // 자동: 센트 거리로 가장 가까운 줄(Hz가 아니라 센트로 재야 저음·고음이 공평)
        let best = 0, bestDist = Infinity;
        this.targets.forEach((t, i) => {
          const dist = Math.abs(NM.centsBetween(freq, t));
          if (dist < bestDist) { bestDist = dist; best = i; }
        });
        if (base.outOfRange) {
          best = this.curString;
        } else if (this.curString === null) {
          this.curString = best; // 처음엔 바로 정한다
        } else if (best !== this.curString) {
          // 옥타브 착오 방지 ③: 새 줄이 연속 3번 가장 가까워야 바꾼다(히스테리시스)
          if (best === this.candString) this.candCount++;
          else { this.candString = best; this.candCount = 1; }
          if (this.candCount >= this.opts.switchFrames) { this.curString = best; this.candCount = 0; }
          else return null; // 아직 확인 중 → 옛 줄 기준 센트(+500¢ 같은 값)를 내보내지 않는다
        } else {
          this.candCount = 0;
        }
        idx = this.curString;
      }

      if (idx === null || idx === undefined) {
        return Object.assign(base, { note: null, octave: null, cents: 0, string: null });
      }
      const st = this.strings[idx];
      const target = this.targets[idx];
      const { note, octave } = NM.midiToName(st.midi);
      return Object.assign(base, {
        note, octave,
        cents: NM.centsBetween(f, target),    // 그 줄 목표에서 몇 센트 벗어났나
        string: { index: idx, no: st.no, name: st.name, targetHz: target },
        midi: st.midi
      });
    }
  };

  // 시험용으로 안쪽 도구도 밖에서 쓸 수 있게 열어 둔다
  T.PitchEngine.yin = yin;
  T.PitchEngine.median = median;
})();
