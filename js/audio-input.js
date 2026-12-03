// audio-input.js — 마이크(또는 시험용 소리)를 받아 '최근 소리 조각'을 꺼내 주는 모듈
//
// 흐름:  마이크 → (소리 노드) → AnalyserNode(최근 소리를 계속 담아 두는 통) → read()로 꺼냄
window.Tuner = window.Tuner || {};

Tuner.AudioInput = class {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.stream = null;
  }

  // 오디오 엔진 켜기. 휴대폰은 '사용자가 버튼을 누른 뒤'에만 소리를 켤 수 있다
  ensureContext() {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  }

  // 마이크 시작. 실패하면 이유를 'denied'(거부) / 'no-mic'(마이크 없음) / 'error'로 알려 준다
  async startMic() {
    const ctx = this.ensureContext();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          // 아래 세 가지는 통화용 기능이다. 켜 두면 악기 소리를 '잡음'으로 여겨
          // 깎거나(잡음 제거), 크기를 멋대로 바꾸거나(자동 음량), 지워 버려서(메아리 제거)
          // 음 높이 분석이 틀어진다. 그래서 모두 끈다.
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });
    } catch (e) {
      const kind = e.name === "NotAllowedError" ? "denied"
        : e.name === "NotFoundError" ? "no-mic" : "error";
      throw Object.assign(new Error(e.message), { kind });
    }
    this.connect(ctx.createMediaStreamSource(this.stream));
  }

  // 아무 소리 노드나 연결(마이크, 또는 test.html의 OscillatorNode)
  // → 마이크든 시험 소리든 똑같은 길로 분석되니까 시험 결과를 믿을 수 있다
  connect(node) {
    const ctx = this.ensureContext();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 8192;              // 통의 크기 = 가장 긴 분석 창(베이스 8192)
    this.analyser.smoothingTimeConstant = 0;   // 부드럽게 하기 끄기(원래 소리 그대로)
    this.buf = new Float32Array(this.analyser.fftSize);
    node.connect(this.analyser);
    this.source = node;
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 48000; }

  // 가장 최근 n개 샘플 꺼내기 (기타 2048, 베이스 8192)
  read(n) {
    this.analyser.getFloatTimeDomainData(this.buf);
    return this.buf.subarray(this.buf.length - n);
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.source) this.source.disconnect();
    this.stream = null;
  }
};
