// note-math.js — 음과 주파수 계산 도구 (화면을 건드리지 않는 순수 계산만)
window.Tuner = window.Tuner || {};

Tuner.NoteMath = {
  // MIDI 번호 → 주파수(Hz)
  // A4(MIDI 69)가 기준음 a4Hz이고, 반음 하나 올라갈 때마다 2의 12제곱근(약 1.0595)배가 된다.
  midiToHz(midi, a4Hz = 440) {
    return a4Hz * Math.pow(2, (midi - 69) / 12);
  },

  // 목표 주파수에서 cents만큼 벗어난 주파수
  // 1센트 = 반음의 1/100. 그래서 100센트 = 반음 = 2^(1/12)배, 1센트 = 2^(1/1200)배.
  shiftByCents(hz, cents) {
    return hz * Math.pow(2, cents / 1200);
  },

  // 주파수(Hz) → MIDI 번호(소수점까지). 위 midiToHz를 거꾸로 푼 식
  //   n = 12 × log2(f ÷ 기준음) + 69
  hzToMidi(hz, a4Hz = 440) {
    return 12 * Math.log2(hz / a4Hz) + 69;
  },

  // 두 주파수 사이가 몇 센트인지 (a가 b보다 높으면 +)
  centsBetween(a, b) {
    return 1200 * Math.log2(a / b);
  },

  // MIDI 번호(정수) → { note: "C#", octave: 4 }
  // 옥타브는 C에서 바뀐다: MIDI 60 = C4, 69 = A4
  midiToName(midi) {
    const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    return { note: NAMES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1 };
  }
};
