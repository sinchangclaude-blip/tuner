// tune-judge.js — "맞았다!"를 판정하는 심판 (화면을 건드리지 않는 순수 계산만)
//
// 규칙 (SPEC 3.8)
//  - ±3센트 안에 0.5초 동안 '계속' 머물면 맞음.
//  - 맞음 표시(초록·✓·스트로브 멈춤)는 ±3센트 안에 있을 때만 보인다.
//  - 맞음이 된 '순간'에 한 번만 신호(justTuned)를 보낸다 → 진동·빛 퍼짐은 이때 한 번만.
//  - 다시 진동하려면 ±6센트 밖으로 나갔다가 다시 0.5초를 채워야 한다.
//    (3과 6 사이에 여유를 두면, 경계에서 살짝 떨려도 진동이 계속 울리지 않는다.)
window.Tuner = window.Tuner || {};

Tuner.TuneJudge = class {
  constructor({ inCents = 3, outCents = 6, holdSec = 0.5 } = {}) {
    this.inCents = inCents;   // 이 안에 들어오면 시간 재기 시작
    this.outCents = outCents; // 맞은 뒤 이 밖으로 나가야 풀림
    this.holdSec = holdSec;   // 이만큼 머물러야 맞음
    this.reset();
  }

  reset() {
    this.heldSec = 0;     // 지금까지 ±3센트 안에 머문 시간(초)
    this.latched = false; // '맞음'을 한 번 받았나? (±6센트 밖으로 나가면 풀림)
  }

  // 매 프레임 호출. cents: 지금 센트값, dt: 지난 프레임부터 흐른 시간(초)
  update(cents, dt) {
    const off = Math.abs(cents); // 얼마나 벗어났는지(부호 없이)
    let justTuned = false;

    if (this.latched) {
      // 이미 맞음을 받은 상태: 6센트 밖으로 나가면 처음 상태로
      if (off > this.outCents) this.reset();
    } else if (off <= this.inCents) {
      // 아직 아니지만 ±3센트 안: 시간을 더해 간다
      this.heldSec += dt;
      if (this.heldSec >= this.holdSec) {
        this.latched = true;
        justTuned = true;   // 바로 이 프레임이 '맞음이 된 순간'
      }
    } else {
      // 밖으로 나갔다 → 처음부터 다시 잰다
      this.heldSec = 0;
    }

    // 화면에 '맞음'으로 보일지: 맞음을 받았고 + 지금도 ±3센트 안일 때만
    const tuned = this.latched && off <= this.inCents;
    return {
      tuned,
      justTuned,
      progress: tuned ? 1 : this.latched ? 0 : Math.min(this.heldSec / this.holdSec, 1) // 0~1, 0.5초 진행 정도
    };
  }
};
