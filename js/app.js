// app.js — 모든 조각을 연결하고, 화면을 매 프레임 그리는 '심장'(requestAnimationFrame 루프)
//
// 흐름:  마이크 → audio-input.js → pitch-engine.js → (이 파일) → 바늘·스트로브·페그·글자
// 개발자 모드에서는 마이크 대신 슬라이더 값을 '들어온 센트값'으로 쓸 수도 있다.
(() => {
  const $ = (id) => document.getElementById(id);
  const { NoteMath, MODES } = Tuner;

  // ── 튜닝 칩 이름 ──
  const CHIP_LABELS = {
    guitar: { standard: "표준", dropD: "Drop D", halfDown: "반음 내림" },
    bass: { four: "4현", five: "5현" },
    strings: { violin: "바이올린", cello: "첼로", contrabass: "콘트라베이스" }
  };

  // ── 저장(localStorage). 휴대폰 브라우저가 막아도 앱은 그대로 돌아가게 try로 감싼다 ──
  const KEY = "tuner.v1.settings";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
  const settings = Object.assign({
    a4: 440, vibrate: true, dev: false, mode: "guitar", response: "smooth",
    tunings: { guitar: "standard", bass: "four", strings: "violin" }
  }, saved);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* 저장 못 해도 괜찮음 */ } };

  // ── 앱 상태 ──
  const state = {
    input: "mic",        // "mic" 또는 "slider"(개발자 모드)
    sel: null,           // 지금 선택(인식)된 줄 번호(배열 칸)
    locked: null,        // 페그로 고정한 줄(없으면 null)
    sliderCents: -12, jitter: false, noise: 0,
    result: null,        // 피치 엔진의 마지막 결과
    refPlaying: false    // 기준음 재생 중이면 분석을 멈춘다(자기 소리를 듣지 않게)
  };

  // ── 부품 만들기 ──
  const screen = $("screen");
  const input = new Tuner.AudioInput();
  const judge = new Tuner.TuneJudge();
  // 바늘 평활기: 작은 떨림은 무시하고 큰 변화만 빨리 따라간다(smoothing.js)
  const smoother = new Tuner.CentsSmoother(settings.response);
  let smoothKey = null;   // 같은 줄·같은 음일 때만 이어서 평활(바뀌면 새로 시작)
  const gauge = new Tuner.Gauge($("gaugeSvg"), $("glow"), $("needleWrap"), $("bandWrap"));
  const strobe = new Tuner.Strobe($("strobeTrack"));
  const head = new Tuner.Headstock($("headSvg"), onPegTap);
  const wheel = new Tuner.NoteWheel($("wheelSvg"), $("wheelNeedle"), $("wheelGlow"));
  const keys = new Tuner.Keyboard($("keysWhite"), $("keysBlack"), $("keyMark"));
  let engine = null;                                // 마이크가 켜지면 만든다(샘플레이트를 알아야 해서)

  const modeDef = () => MODES[settings.mode];
  const tuningId = () => settings.tunings[settings.mode];
  const strings = () => (modeDef().tunings ? modeDef().tunings[tuningId()] : null);

  // ────────────────────────────────────────
  // 모드·튜닝 바꾸기
  // ────────────────────────────────────────
  function applyMode() {
    const mode = settings.mode;
    screen.dataset.mode = mode;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.mode === mode));

    // 튜닝 칩 다시 만들기 (크로매틱은 칩 없음)
    const chips = $("chips");
    chips.textContent = "";
    const labels = CHIP_LABELS[mode] || {};
    Object.keys(labels).forEach((id) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (id === tuningId() ? " is-active" : "");
      b.dataset.tuning = id;
      b.textContent = labels[id];
      chips.appendChild(b);
    });

    const strs = strings();
    if (strs) head.setStrings(strs);
    head.clearTuned();
    state.locked = null; head.setLocked(null);
    // 현악기는 보통 A현부터 맞추므로 A현을 미리 선택해 둔다(SPEC 3.5). 나머지는 소리가 들어오면 정한다
    state.sel = strs ? (mode === "strings" ? Math.max(0, strs.findIndex((s) => s.name[0] === "A")) : 0) : null;
    head.setSelected(state.sel);
    judge.reset(); smoother.reset(); smoothKey = null;
    if (engine) engine.setMode(mode, tuningId());
    updateAutoBtn();
    lastText = {};
    save();
  }

  $("tabs").addEventListener("click", (e) => {
    const t = e.target.closest(".tab");
    if (!t || t.dataset.mode === settings.mode) return;
    settings.mode = t.dataset.mode;
    applyMode();
  });
  $("chips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    settings.tunings[settings.mode] = c.dataset.tuning;
    applyMode();
  });

  // 페그 누르기: 마이크 모드에서는 '그 줄로 고정/해제', 슬라이더 모드에서는 '그 줄 선택'
  function onPegTap(idx) {
    if (state.input === "mic") {
      state.locked = state.locked === idx ? null : idx;
      if (engine) engine.lockString(state.locked);
      head.setLocked(state.locked);
      if (state.locked !== null) state.sel = idx;
    } else {
      state.sel = idx;
    }
    head.setSelected(state.sel);
    judge.reset(); smoother.reset(); smoothKey = null;
    updateAutoBtn();
    lastText = {};
  }
  function updateAutoBtn() {
    const strs = strings();
    const st = state.locked !== null && strs ? strs[state.locked] : null;
    const isStrings = settings.mode === "strings";
    $("autoBtn").textContent = st ? (isStrings ? `${st.name[0]}현 고정` : `${st.no}번 줄 고정`) : "자동";
    $("autoBtn").classList.toggle("is-locked", !!st);
  }
  $("autoBtn").addEventListener("click", () => { if (state.locked !== null) onPegTap(state.locked); });

  // ────────────────────────────────────────
  // 시작 화면(S0)과 마이크
  // ────────────────────────────────────────
  if (saved.mode) {
    const tl = CHIP_LABELS[settings.mode] ? " · " + CHIP_LABELS[settings.mode][tuningId()] : "";
    $("lastUsed").textContent = `마지막: ${MODES[settings.mode].label}${tl} · A4=${settings.a4}Hz`;
    $("lastUsed").hidden = false;
  }

  $("startBtn").addEventListener("click", async () => {
    const btn = $("startBtn");
    btn.disabled = true; btn.textContent = "마이크 준비 중…";
    $("startError").hidden = true;
    try {
      await input.startMic();
      engine = new Tuner.PitchEngine({ sampleRate: input.sampleRate, mode: settings.mode, tuning: tuningId(), a4: settings.a4 });
      engine.lockString(state.locked);
      state.input = "mic";
      $("startOverlay").hidden = true;
      Tuner.Device.keepAwake(true);              // 튜닝 중에는 화면이 꺼지지 않게
      log(`시작: ${navigator.userAgent} · 샘플레이트 ${input.sampleRate}Hz · 지연 ${(input.ctx.baseLatency * 1000).toFixed(1)}ms`);
    } catch (e) {
      const msg = {
        denied: "마이크 권한이 거부되었습니다. Chrome 주소창 왼쪽의 아이콘 → 권한 → 마이크를 '허용'으로 바꾼 뒤 다시 눌러 주세요.",
        "no-mic": "마이크를 찾을 수 없습니다. 이어폰 마이크 연결을 확인해 주세요."
      }[e.kind] || (window.isSecureContext
        ? "마이크를 켜지 못했습니다: " + e.message
        : "마이크는 https 주소에서만 쓸 수 있습니다. GitHub Pages 주소로 열어 주세요.");
      $("startError").textContent = msg;
      $("startError").hidden = false;
      btn.disabled = false; btn.textContent = "다시 시도";
    }
  });
  // 마이크 없이 둘러보기 → 슬라이더 입력 + 개발자 패널
  $("noMicBtn").addEventListener("click", () => {
    $("startOverlay").hidden = true;
    setInput("slider");
    settings.dev = true; applyDev();
  });

  // 다른 앱에 갔다 돌아오면 멈춘 오디오를 다시 깨운다(화면 꺼짐 방지는 device.js가 다시 요청)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && input.ctx && input.ctx.state === "suspended") input.ctx.resume();
  });

  // ────────────────────────────────────────
  // 설정 시트(S4)
  // ────────────────────────────────────────
  const openSheet = () => { $("sheet").hidden = false; $("sheetBack").hidden = false; };
  const closeSheet = () => { $("sheet").hidden = true; $("sheetBack").hidden = true; };
  $("settingsBtn").addEventListener("click", openSheet);
  $("refChip").addEventListener("click", openSheet);
  $("sheetClose").addEventListener("click", closeSheet);
  $("sheetBack").addEventListener("click", closeSheet);

  function setA4(v) {
    settings.a4 = Math.max(430, Math.min(450, Math.round(v)));
    $("a4Value").textContent = settings.a4;
    $("refHz").textContent = settings.a4;
    if (engine) engine.setA4(settings.a4);
    judge.reset(); smoother.reset(); smoothKey = null; lastText = {};
    save();
  }
  $("a4Minus").addEventListener("click", () => setA4(settings.a4 - 1));
  $("a4Plus").addEventListener("click", () => setA4(settings.a4 + 1));
  document.querySelectorAll("[data-a4]").forEach((b) => b.addEventListener("click", () => setA4(+b.dataset.a4)));
  $("vibrateToggle").addEventListener("change", (e) => { settings.vibrate = e.target.checked; save(); });
  // 바늘 반응 속도(부드럽게/보통/빠르게)
  function applyResponse() {
    smoother.setPreset(settings.response);
    document.querySelectorAll("[data-resp]").forEach((b) => b.classList.toggle("is-active", b.dataset.resp === settings.response));
  }
  document.querySelectorAll("[data-resp]").forEach((b) => b.addEventListener("click", () => {
    settings.response = b.dataset.resp; applyResponse(); save();
  }));
  applyResponse();

  // 개발자 모드: 켜야만 개발자 패널(슬라이더 등)이 보인다
  function applyDev() {
    $("devToggle").checked = settings.dev;
    $("dev").hidden = !settings.dev;
    if (!settings.dev && state.input === "slider" && engine) setInput("mic"); // 끄면 마이크로 돌아감
    save();
  }
  $("devToggle").addEventListener("change", (e) => { settings.dev = e.target.checked; applyDev(); });

  function setInput(kind) {
    if (kind === "mic" && !engine) {           // 마이크를 아직 안 켰으면 시작 화면으로
      $("startOverlay").hidden = false;
      return;
    }
    state.input = kind;
    document.querySelectorAll(".seg-btn[data-input]").forEach((b) => b.classList.toggle("is-active", b.dataset.input === kind));
    $("sliderBox").hidden = kind !== "slider";
    if (kind === "slider" && state.sel === null) { state.sel = 0; head.setSelected(0); }
    judge.reset(); lastText = {};
  }
  document.querySelectorAll(".seg-btn[data-input]").forEach((b) => b.addEventListener("click", () => setInput(b.dataset.input)));

  // 슬라이더
  const fmt = (v, digits) => (v < 0 ? "−" : v > 0 ? "+" : "") + Math.abs(v).toFixed(digits);
  const slider = $("devSlider");
  slider.addEventListener("input", () => {
    state.sliderCents = parseFloat(slider.value);
    $("devValue").textContent = fmt(state.sliderCents, 1) + "¢";
  });
  document.querySelectorAll("[data-set]").forEach((b) =>
    b.addEventListener("click", () => { slider.value = b.dataset.set; slider.dispatchEvent(new Event("input")); }));
  $("jitter").addEventListener("change", (e) => { state.jitter = e.target.checked; state.noise = 0; });

  // ────────────────────────────────────────
  // 진단 기록: 개발자 모드에서 [기록 복사] → 붙여넣어 보내면 원인 찾기가 쉽다
  // ────────────────────────────────────────
  const LOG = [];
  function log(line) {
    LOG.push(line);
    if (LOG.length > 600) LOG.shift();          // 최근 600줄만 기억(약 10초)
  }
  let consoleTime = 0;
  function logResult(t, r) {
    const flags = r ? [r.silent && "소리없음", r.held && "유지", r.outOfRange && "범위밖"].filter(Boolean).join(",") : "결과없음";
    const line = r
      ? `t=${t.toFixed(3)} f=${r.freq.toFixed(3)} ${r.note}${r.octave}` +
        `${r.string ? " " + r.string.no + "번" : ""} ${fmt(r.cents, 2)}¢ 신뢰=${r.confidence.toFixed(3)} ` +
        `레벨=${engine.lastDb.toFixed(1)}dB ` +
        (engine.lastPartials ? `배음=${engine.lastPartials.n} B=${engine.lastPartials.B.toExponential(2)} ` : "") + flags
      : `t=${t.toFixed(3)} 레벨=${engine.lastDb ? engine.lastDb.toFixed(1) : "—"}dB ${flags}`;
    log(line);
    if (settings.dev && t - consoleTime > 0.25) { consoleTime = t; console.log("[tuner]", line); }
  }
  $("copyLog").addEventListener("click", async () => {
    const headLine = `튜너 진단 · 모드 ${settings.mode}/${tuningId() || "-"} · A4=${settings.a4} · ` +
      `샘플레이트 ${input.sampleRate} · 창 ${engine ? engine.windowSize + "/" + engine.frameSize : "-"}`;
    const text = [headLine, ...LOG].join("\n");
    try { await navigator.clipboard.writeText(text); $("copyMsg").textContent = `${LOG.length}줄 복사됨`; }
    catch (e) { console.log(text); $("copyMsg").textContent = "복사 실패 → 콘솔에 출력함"; }
  });

  // ────────────────────────────────────────
  // 글자: 값이 '달라졌을 때만', 그리고 1초에 10번까지만 바꾼다
  // ────────────────────────────────────────
  let lastText = {};
  function setText(id, text) {
    if (lastText[id] === text) return;
    lastText[id] = text;
    $(id).textContent = text;
  }
  function setNote(name) {
    if (lastText.note === name) return;
    lastText.note = name;
    const m = name.match(/^(.+?)(-?\d)$/);       // "E2" → 큰 E + 작은 2
    const el = $("noteName");
    el.textContent = m ? m[1] : name;
    if (m) { const sm = document.createElement("small"); sm.textContent = m[2]; el.appendChild(sm); }
  }
  function setMessage(msg) {                       // 센트 자리에 안내 문구
    if (lastText.cents === msg) return;
    lastText.cents = msg;
    $("cents").textContent = msg;
    $("cents").classList.toggle("is-msg", true);
  }
  // 센트 표시: 높으면 "+8", 낮으면 "−12", 맞으면 "0". 뒤에 작은 ¢
  // (♯·♭은 'E♭'처럼 음이름으로 읽혀 헷갈리므로, 높낮이는 화살표와 +/−로만 보여 준다)
  function setCents(c, tuned) {
    const n = tuned ? 0 : Math.round(c);
    const text = n === 0 ? "0" : fmt(n, 0);
    if (lastText.cents === text) return;
    lastText.cents = text;
    const el = $("cents");
    el.textContent = text;
    const u = document.createElement("span"); u.className = "u"; u.textContent = "¢";
    el.appendChild(u);
    el.classList.remove("is-msg");
  }
  // 아래 한 줄 안내: 무엇을 하면 되는지 말로 알려 준다
  function hintFor(s) {
    const strung = settings.mode !== "chromatic";
    if (s === "sharp") return strung ? "높음 · 줄을 조금 풀어 주세요" : "높음";
    if (s === "flat") return strung ? "낮음 · 줄을 조금 조여 주세요" : "낮음";
    if (s === "near") return "거의 맞음 · 그대로 두세요";
    if (s === "tuned") return "맞음";
    return "";
  }

  // ────────────────────────────────────────
  // 입력 레벨 막대: 막대 5개의 opacity만 바꾼다
  // ────────────────────────────────────────
  const bars = [...document.querySelectorAll("#level i")];
  let lastLevel = -1;
  function drawLevel(db) {
    const n = db === undefined ? 0 : Math.max(0, Math.min(5, Math.round((db + 60) / 10))); // −60dB~−10dB → 0~5칸
    if (n === lastLevel) return;
    lastLevel = n;
    bars.forEach((b, i) => { b.style.opacity = i < n ? 1 : 0.2; });
  }

  // ────────────────────────────────────────
  // 심장: 매 프레임 한 번
  // ────────────────────────────────────────
  let lastTime = performance.now(), lastAnalysis = 0, textTime = 0, frames = 0, fpsTime = 0;
  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05); // 지난 프레임부터 흐른 시간(초)
    lastTime = now;
    const t = now / 1000;

    // 1) 이번 프레임에 보여 줄 값 정하기 → view
    let view;
    if (state.input === "slider") {
      view = sliderView(dt);
    } else if (engine) {
      // 분석은 1초에 60번까지만(120Hz 화면에서도 계산량이 두 배가 되지 않게)
      if (!state.refPlaying && now - lastAnalysis >= 15) {
        lastAnalysis = now;
        state.result = engine.process(input.read(engine.frameSize), t);
        logResult(t, state.result);
        // 새 결과가 왔을 때만 평활기에 넣는다(화면이 120Hz여도 분석은 60Hz)
        const r = state.result;
        if (r && !r.silent) {
          const key = r.string ? "s" + r.string.index : "m" + r.midi;
          if (key !== smoothKey) { smoother.reset(); smoothKey = key; }
          state.smoothCents = smoother.update(r.cents, t);
        } else if (r && r.silent && r.silentSec > 0.3) {
          smoother.reset(); smoothKey = null;
        }
      }
      drawLevel(engine.lastDb);
      view = micView(state.result);
    } else {
      view = { kind: "idle" };
    }

    // 2) 맞음 판정 — 소리가 있을 때만. 소리가 끊기면 판정 시간을 0으로(SPEC 3.9)
    let j = { tuned: false, justTuned: false, progress: 0 };
    if (view.kind === "sound" && view.settling) {
      // 튕긴 직후(0.35초)는 줄이 실제로 조금 높게 울리므로 맞음 판정 시간을 세지 않는다
      j = { tuned: false, justTuned: false, progress: 0 };
    } else if (view.kind === "sound") {
      j = judge.update(view.cents, dt);
      if (j.justTuned) {
        head.setTuned(state.sel, true);                                   // 페그에 체크 ✓
        if (settings.vibrate) Tuner.Device.vibrate(40);                   // 진동 한 번(40ms)
      }
      // 체크는 소리가 끊겨도 남겨 둔다(맞춘 줄 표시). 소리가 있는데 6센트 넘게 벗어나면 지운다
      if (Math.abs(view.cents) > 6 && head.isTuned(state.sel)) head.setTuned(state.sel, false);
    } else {
      judge.reset();
    }

    // 3) 움직이는 것들 (transform·opacity만)
    const needleCents = view.kind === "sound" ? view.cents : view.kind === "out" ? Math.sign(view.cents) * 50 : 0;
    gauge.update(needleCents, dt, j, view.kind === "quiet" || view.kind === "idle");
    strobe.update(view.kind === "sound" ? view.cents : 0, dt, j.tuned);
    if (settings.mode === "chromatic") {
      // 원판: 소리가 있으면 그 음의 위치로, 없으면 그 자리에서 천천히 멈춤
      wheel.update(view.kind === "sound" || view.kind === "out" ? view.midi : null, dt, j);
      keys.show(view.kind === "idle" ? null : view.midi === undefined ? null : view.midi);
    }

    // 4) 상태(색·흐림)
    const s = view.kind === "sound"
      ? (j.tuned ? "tuned" : view.cents < -3 ? "flat" : view.cents > 3 ? "sharp" : "near")
      : view.kind === "quiet" ? (screen.dataset.state === "idle" ? "idle" : screen.dataset.state) : view.kind;
    if (screen.dataset.state !== s) screen.dataset.state = s;
    screen.classList.toggle("is-quiet", view.kind === "quiet");

    // 페그 선택 표시
    if (view.sel !== undefined && view.sel !== state.sel) {
      state.sel = view.sel;
      head.setSelected(state.sel);
      judge.reset();
    }

    // 5) 글자(0.1초마다 또는 상태가 바뀔 때)
    textTime += dt;
    if (textTime >= 0.1 || lastText.state !== s) {
      textTime = 0; lastText.state = s; drawText(view, s);
      if (settings.dev) setText("devLine", devLine());
    }

    // 6) FPS
    frames++; fpsTime += dt;
    if (fpsTime >= 0.5) { setText("fps", Math.round(frames / fpsTime) + " fps"); frames = 0; fpsTime = 0; }

    requestAnimationFrame(frame);
  }

  // 개발자 패널 한 줄 요약: 엔진이 지금 무엇을 보고 있는지
  function devLine() {
    if (state.input === "slider") return "입력: 슬라이더(가짜 값)";
    if (!engine) return "엔진: 마이크 꺼짐";
    const r = state.result;
    const lv = engine.lastDb !== undefined ? engine.lastDb.toFixed(0) + "dB" : "—";
    if (!r) return `엔진: 소리 기다림 · 레벨 ${lv}`;
    const flags = [r.silent && "소리없음", r.held && "유지", r.outOfRange && "범위밖", state.locked !== null && "고정"].filter(Boolean).join(" ");
    const pa = engine.lastPartials;
    const harm = pa ? `배음 ${pa.n}개 · B ${(pa.B * 1e4).toFixed(2)}e-4` : "배음 —";
    return `${r.freq.toFixed(2)}Hz · ${harm} · 신뢰 ${r.confidence.toFixed(2)} · ${lv} ${flags}`;
  }

  // 슬라이더 입력 → view
  function sliderView(dt) {
    if (state.jitter) {
      state.noise += (Math.random() - 0.5) * 7 * Math.sqrt(dt);
      state.noise *= Math.exp(-5 * dt);
    }
    const c = state.sliderCents + (state.jitter ? state.noise : 0);
    const strs = strings();
    if (!strs) {                                   // 크로매틱: A4 기준으로 보여 줌
      const target = NoteMath.midiToHz(69, settings.a4);
      return { kind: "sound", cents: c, note: "A4", hz: NoteMath.shiftByCents(target, c), target, midi: 69 + c / 100 };
    }
    const sel = state.sel === null ? 0 : state.sel;
    const st = strs[sel];
    const target = NoteMath.midiToHz(st.midi, settings.a4);
    return { kind: "sound", cents: c, note: st.name, hz: NoteMath.shiftByCents(target, c), target, sel };
  }

  // 엔진 결과 → view
  function micView(r) {
    if (!r) return { kind: "idle" };
    const note = r.string ? r.string.name : `${r.note.replace("#", "♯")}${r.octave}`;
    const target = r.string ? r.string.targetHz : NoteMath.midiToHz(r.midi, settings.a4);
    // 화면에는 평활한 센트를 쓴다(바늘·글자·맞음 판정 모두 같은 값 → 서로 어긋나지 않음)
    const cents = state.smoothCents !== undefined && smoothKey !== null ? state.smoothCents : r.cents;
    const base = {
      cents, note, target, sel: r.string ? r.string.index : undefined,
      hz: NoteMath.shiftByCents(target, cents),
      // 소수점까지의 음 번호(원판·건반용): 크로매틱은 가장 가까운 음 + 평활한 센트
      midi: r.string ? NoteMath.hzToMidi(r.freq, settings.a4) : r.midi + cents / 100,
      settling: !!r.settling
    };
    if (r.silent) return Object.assign(base, { kind: "quiet", silentSec: r.silentSec });
    if (r.outOfRange) return Object.assign(base, { kind: "out" });
    return Object.assign(base, { kind: "sound" });
  }

  function drawText(view, s) {
    const pluckMsg = settings.mode === "strings" ? "줄을 켜 주세요" : "줄을 튕겨 주세요";
    if (view.kind === "idle" || (view.kind === "quiet" && view.silentSec >= 1)) {
      // 소리가 1초 넘게 없으면 "—" (SPEC 3.9)
      setNote("—"); setMessage(pluckMsg); setText("hint", "");
      setText("hzNow", "—");
      setText("hzTarget", view.target ? view.target.toFixed(2) : "—");
      setText("wheelHz", "—");
      if (view.kind === "idle") wheel.clearActive();
      return;
    }
    if (view.kind === "out") {
      setNote(view.note); setMessage("범위 밖"); setText("hint", "튜닝 범위를 벗어난 소리예요");
    } else {
      setNote(view.note);
      setCents(view.cents, s === "tuned");
      setText("hint", view.settling ? "튕긴 직후라 살짝 높게 들려요 · 잠시만요" : hintFor(s));
    }
    setText("hzNow", view.hz.toFixed(1));
    setText("hzTarget", view.target.toFixed(2));
    if (settings.mode === "chromatic") setText("wheelHz", view.hz.toFixed(1));
  }

  // ────────────────────────────────────────
  // 기준음 재생(2초). 베이스·콘트라베이스는 휴대폰 스피커로 잘 안 들려서 한 옥타브 위로
  // ────────────────────────────────────────
  let osc = null;
  $("refBtn").addEventListener("click", () => {
    if (osc) { osc.stop(); return; }
    const ctx = input.ensureContext();
    const strs = strings();
    let hz;
    if (strs) {
      const st = strs[state.sel === null ? 0 : state.sel];
      hz = NoteMath.midiToHz(st.midi, settings.a4);
      if (settings.mode === "bass" || tuningId() === "contrabass") hz *= 2;
    } else {
      hz = state.result && state.result.midi ? NoteMath.midiToHz(state.result.midi, settings.a4) : settings.a4;
    }
    const gain = ctx.createGain();
    osc = ctx.createOscillator();
    osc.frequency.value = hz;
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.3, t0 + 0.03);
    gain.gain.setValueAtTime(0.3, t0 + 1.8);
    gain.gain.linearRampToValueAtTime(0, t0 + 2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + 2);
    state.refPlaying = true;
    $("refBtn").textContent = "■ 정지";
    osc.onended = () => {
      osc = null; state.refPlaying = false;
      if (engine) engine.reset();                // 재생 중 소리는 잊고 새로 시작
      $("refBtn").textContent = "▶ 기준음";
    };
  });

  // 홈 화면에 설치 안 했으면 시작 화면에 설치 방법 한 줄(SPEC S0)
  $("installHint").hidden = Tuner.Device.installed;

  // ── 시작 ──
  $("a4Value").textContent = settings.a4;
  $("refHz").textContent = settings.a4;
  $("vibrateToggle").checked = settings.vibrate;
  applyMode();
  applyDev();
  setInput("mic");             // 마이크가 없으면 시작 화면이 그대로 보인다
  Tuner.Device.registerServiceWorker();   // 오프라인 사용 준비
  requestAnimationFrame(frame);
})();
