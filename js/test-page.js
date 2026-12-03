// test-page.js — test.html 전용: 정확한 시험음을 만들어 피치 엔진을 채점한다
(() => {
  const $ = (id) => document.getElementById(id);
  const NM = Tuner.NoteMath;

  // 시험 목록: 입력 주파수, 어떤 모드로 들을지
  const CASES = [
    { hz: 30.87,  mode: "bass",      tuning: "five" },
    { hz: 41.20,  mode: "bass",      tuning: "four" },
    { hz: 82.41,  mode: "guitar",    tuning: "standard" },
    { hz: 440,    mode: "chromatic", tuning: null },
    { hz: 1000,   mode: "chromatic", tuning: null }
  ];

  // 정답(음·줄)은 기준음 A4에 따라 달라지므로 그때그때 계산한다
  // 예) 1000Hz는 A4=440이면 B5, A4=432면 C6
  function expected(c, a4) {
    const M = Tuner.MODES[c.mode];
    if (!M.tunings) {
      const { note, octave } = NM.midiToName(Math.round(NM.hzToMidi(c.hz, a4)));
      return `${note}${octave}`;
    }
    const strs = M.tunings[c.tuning];
    let best = strs[0];
    for (const st of strs) {
      if (Math.abs(NM.centsBetween(c.hz, NM.midiToHz(st.midi, a4))) <
          Math.abs(NM.centsBetween(c.hz, NM.midiToHz(best.midi, a4)))) best = st;
    }
    const { note, octave } = NM.midiToName(best.midi);
    return `${note}${octave} · ${best.no}번 줄`;
  }
  const MODE_LABEL = { bass: "베이스", guitar: "기타", chromatic: "크로매틱" };
  const PASS_CENTS = 1;          // 합격 기준 ±1센트
  const SOUND_SEC = 1.0;         // 소리 길이
  const SCORE_FROM = 0.3;        // 이 시각부터 끝까지 오차를 잰다(베이스 창 0.17초 + 안정 시간)
  const FADE_SEC = 0.1;          // 끝에 줄어드는 시간(실제 줄처럼 서서히 작아지게)
  const TOTAL_SEC = 1.5;         // 끝난 뒤 '유지' 확인까지 포함한 전체 길이

  const err = (measured, truth) => NM.centsBetween(measured, truth); // 오차(센트)
  const label = (r) => (r && r.note ? `${r.note}${r.octave}` : "—");
  const strLabel = (r) => (r && r.string ? `${r.string.no}번 ${r.string.name}` : "—");

  // 한 시험의 결과를 모으는 도우미
  function makeScorer(c, a4) {
    const expect = expected(c, a4);
    return {
      c, firstOk: null, maxErr: 0, lastSounding: null, held: null,
      // t: 소리 시작부터 몇 초, r: 엔진 결과
      add(t, r) {
        if (!r) return;
        if (t <= SOUND_SEC && !r.silent) {
          const e = err(r.freq, c.hz);
          if (this.firstOk === null && Math.abs(e) <= PASS_CENTS) this.firstOk = t;
          if (t >= SCORE_FROM) this.maxErr = Math.max(this.maxErr, Math.abs(e)); // 0.3초 ~ 끝
          this.lastSounding = r;
        }
        if (t >= TOTAL_SEC - 0.05) this.held = r;
      },
      result() {
        const r = this.lastSounding;
        const recog = r ? (r.string ? `${label(r)} · ${r.string.no}번 줄` : label(r)) : "";
        const recogOk = recog === expect;
        const holdOk = !!(this.held && this.held.silent && r && Math.abs(err(this.held.freq, c.hz)) <= PASS_CENTS);
        return {
          hz: c.hz, mode: c.mode, freq: r ? r.freq : NaN, maxErr: this.maxErr,
          note: label(r), string: strLabel(r), cents: r ? r.cents : NaN,
          confidence: r ? r.confidence : NaN, response: this.firstOk, recog, recogOk, holdOk,
          pass: !!r && this.maxErr <= PASS_CENTS && recogOk && holdOk
        };
      }
    };
  }

  // 시험음 크기 모양: 처음 0.01초 동안 커지고, SOUND_SEC에서 FADE_SEC 동안 작아짐
  function shapeGain(gainParam, t0) {
    gainParam.setValueAtTime(0, t0);
    gainParam.linearRampToValueAtTime(0.5, t0 + 0.01);
    gainParam.setValueAtTime(0.5, t0 + SOUND_SEC);
    gainParam.linearRampToValueAtTime(0, t0 + SOUND_SEC + FADE_SEC);
  }

  // ── 빠른 시험: OfflineAudioContext로 소리를 '미리' 만들어 두고 1/60초씩 잘라 넣기 ──
  async function runOffline(c, wave, a4, sr) {
    const ctx = new OfflineAudioContext(1, Math.ceil(sr * TOTAL_SEC), sr);
    const osc = new OscillatorNode(ctx, { type: wave, frequency: c.hz });
    const g = new GainNode(ctx, { gain: 0 });
    shapeGain(g.gain, 0);
    osc.connect(g).connect(ctx.destination);
    osc.start(0);
    const data = (await ctx.startRendering()).getChannelData(0);

    const eng = new Tuner.PitchEngine({ sampleRate: sr, mode: c.mode, tuning: c.tuning, a4 });
    const N = eng.frameSize;
    const hop = Math.round(sr / 60);               // 1/60초 = 화면 한 프레임
    const sc = makeScorer(c, a4);
    for (let end = N; end <= data.length; end += hop) {
      const t = end / sr;
      sc.add(t, eng.process(data.subarray(end - N, end), t));
    }
    return sc.result();
  }

  // ── 실시간 시험: 앱과 같은 길(AudioInput → AnalyserNode)로 매 프레임 꺼내기 ──
  async function runLive(c, wave, a4, input) {
    const ctx = input.ensureContext();
    const osc = new OscillatorNode(ctx, { type: wave, frequency: c.hz });
    const g = new GainNode(ctx, { gain: 0 });
    const mute = new GainNode(ctx, { gain: 0 });   // 소리는 스피커로 안 보냄(분석만)
    osc.connect(g);
    input.connect(g);                              // 마이크 자리에 시험음을 꽂는다
    g.connect(mute).connect(ctx.destination);      // 브라우저가 계산을 멈추지 않게 연결만 해 둠
    const t0 = ctx.currentTime + 0.05;
    shapeGain(g.gain, t0);
    osc.start(t0);
    osc.stop(t0 + TOTAL_SEC);

    const eng = new Tuner.PitchEngine({ sampleRate: ctx.sampleRate, mode: c.mode, tuning: c.tuning, a4 });
    const sc = makeScorer(c, a4);
    await new Promise((done) => {
      const tick = () => {
        const t = ctx.currentTime - t0 - ctx.baseLatency; // 소리 시작부터 몇 초
        if (t >= 0) sc.add(t, eng.process(input.read(eng.frameSize), t));
        if (t < TOTAL_SEC) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    g.disconnect(); osc.disconnect();
    return sc.result();
  }

  // ── 표 그리기 ──
  const fmt = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : "—");
  const signed = (v, d) => (Number.isFinite(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) : "—");
  function row(r) {
    const tr = document.createElement("tr");
    const cells = [
      [fmt(r.hz, 2), "num"], [MODE_LABEL[r.mode], ""], [fmt(r.freq, 3), "num"],
      [fmt(r.maxErr, 3), "num " + (r.maxErr <= PASS_CENTS ? "ok" : "bad")],
      [r.note, r.recogOk ? "" : "bad"], [r.string, r.recogOk ? "" : "bad"],
      [signed(r.cents, 2), "num"], [fmt(r.confidence, 3), "num"],
      [r.response === null ? "—" : r.response.toFixed(3) + "초", "num"],
      [r.holdOk ? "유지 ✓" : "✗", r.holdOk ? "ok" : "bad"],
      [r.pass ? "통과" : "실패", r.pass ? "ok" : "bad"]
    ];
    for (const [text, cls] of cells) {
      const td = document.createElement("td");
      td.textContent = text;            // 값은 글자로만 넣는다
      td.className = cls;
      tr.appendChild(td);
    }
    return tr;
  }

  let liveInput = null;
  async function run(kind) {
    const wave = $("wave").value, a4 = parseFloat($("a4").value) || 440;
    const sr = parseInt($("sr").value, 10);
    $("runOffline").disabled = $("runLive").disabled = true;
    $("rows").textContent = "";
    $("summary").className = "summary";
    $("summary").textContent = "시험 중…";
    const results = [];
    try {
      if (kind === "live") {
        liveInput = liveInput || new Tuner.AudioInput();
        if (!liveInput.ctx) liveInput.ctx = new AudioContext({ sampleRate: sr, latencyHint: "interactive" });
      }
      for (const c of CASES) {
        const r = kind === "live" ? await runLive(c, wave, a4, liveInput) : await runOffline(c, wave, a4, sr);
        results.push(r);
        $("rows").appendChild(row(r));
      }
      const passed = results.filter((r) => r.pass).length;
      const worst = Math.max(...results.map((r) => r.maxErr));
      $("summary").textContent =
        `${kind === "live" ? "실시간" : "빠른"} 시험 · ${wave} · ${sr}Hz — ${results.length}개 중 ${passed}개 통과 (최대 오차 ${worst.toFixed(3)}¢)`;
      $("summary").classList.add(passed === results.length ? "pass" : "fail");
    } catch (e) {
      $("summary").textContent = "오류: " + e.message;
      $("summary").classList.add("fail");
    }
    window.__testResults = results;     // 자동 시험 도구가 읽어 가는 자리
    $("runOffline").disabled = $("runLive").disabled = false;
  }

  $("runOffline").addEventListener("click", () => run("offline"));
  $("runLive").addEventListener("click", () => run("live"));
  window.__runTest = run;
})();
