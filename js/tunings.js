// tunings.js — 악기별 튜닝 목록과 분석 설정 (SPEC 6.1 형식을 그대로 JS로 옮긴 것)
//
// 주파수는 적지 않고 MIDI 번호만 적는다. 기준음(A4=440 등)이 바뀌면
// note-math.js가 다시 계산하므로 표를 고칠 필요가 없다.
// (나중에 data/tunings.json 파일로 옮겨도 모양은 같다)
window.Tuner = window.Tuner || {};

Tuner.MODES = {
  guitar: {
    label: "기타",
    windowSize: 2048,  // 한 번에 분석할 소리 조각 길이(샘플 수). 48kHz면 약 0.043초
    downsample: 1,     // 줄이지 않음
    tunings: {
      standard: [
        { no: 6, name: "E2", midi: 40 }, { no: 5, name: "A2", midi: 45 },
        { no: 4, name: "D3", midi: 50 }, { no: 3, name: "G3", midi: 55 },
        { no: 2, name: "B3", midi: 59 }, { no: 1, name: "E4", midi: 64 }
      ],
      dropD: [
        { no: 6, name: "D2", midi: 38 }, { no: 5, name: "A2", midi: 45 },
        { no: 4, name: "D3", midi: 50 }, { no: 3, name: "G3", midi: 55 },
        { no: 2, name: "B3", midi: 59 }, { no: 1, name: "E4", midi: 64 }
      ],
      halfDown: [
        { no: 6, name: "E♭2", midi: 39 }, { no: 5, name: "A♭2", midi: 44 },
        { no: 4, name: "D♭3", midi: 49 }, { no: 3, name: "G♭3", midi: 54 },
        { no: 2, name: "B♭3", midi: 58 }, { no: 1, name: "E♭4", midi: 63 }
      ]
    }
  },
  bass: {
    label: "베이스",
    windowSize: 8192,  // 저음은 한 번 떨리는 데 오래 걸려서(30Hz면 0.033초) 조각을 길게
    downsample: 4,     // 8192개를 4개씩 묶어 2048개로 줄여서 계산량을 맞춘다
    minHz: 30,         // 30Hz까지 잡는다(5현 B0 = 30.87Hz)
    tunings: {
      four: [
        { no: 4, name: "E1", midi: 28 }, { no: 3, name: "A1", midi: 33 },
        { no: 2, name: "D2", midi: 38 }, { no: 1, name: "G2", midi: 43 }
      ],
      five: [
        { no: 5, name: "B0", midi: 23 }, { no: 4, name: "E1", midi: 28 },
        { no: 3, name: "A1", midi: 33 }, { no: 2, name: "D2", midi: 38 },
        { no: 1, name: "G2", midi: 43 }
      ]
    }
  },
  strings: {
    label: "현악기",
    windowSize: 2048, downsample: 1,
    tunings: {
      violin: [
        { no: 4, name: "G3", midi: 55 }, { no: 3, name: "D4", midi: 62 },
        { no: 2, name: "A4", midi: 69 }, { no: 1, name: "E5", midi: 76 }
      ],
      cello: [
        { no: 4, name: "C2", midi: 36 }, { no: 3, name: "G2", midi: 43 },
        { no: 2, name: "D3", midi: 50 }, { no: 1, name: "A3", midi: 57 }
      ],
      // 콘트라베이스는 베이스 기타처럼 저음이라 저음용 설정을 따로 쓴다
      contrabass: [
        { no: 4, name: "E1", midi: 28 }, { no: 3, name: "A1", midi: 33 },
        { no: 2, name: "D2", midi: 38 }, { no: 1, name: "G2", midi: 43 }
      ]
    },
    lowOverride: { contrabass: { windowSize: 8192, downsample: 4, minHz: 30 } }
  },
  chromatic: {
    label: "크로매틱",
    windowSize: 2048, downsample: 1,
    minHz: 50, maxHz: 2100  // 줄이 없으니 넓게: 약 G1 ~ C7
  }
};

// 예전 이름(app.js가 쓰는 기타 튜닝 목록)도 그대로 쓸 수 있게
Tuner.TUNINGS = Tuner.MODES.guitar.tunings;
