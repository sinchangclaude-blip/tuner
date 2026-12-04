# 참고한 오픈소스와 방법

이 앱의 피치 엔진(js/pitch-engine.js, js/partials.js)은 아래 공개 자료의 **방법(알고리즘)**을 참고해 새로 작성했습니다.
다른 프로젝트의 소스 코드를 그대로 복사하지는 않았습니다.

| 출처 | 라이선스 | 참고한 내용 |
|---|---|---|
| saintmatthieu/guitar-tuner — https://github.com/saintmatthieu/guitar-tuner | MIT | 튕김(온셋) 감지 후 다시 찾기, ×2·÷2·÷3 후보를 배음열에 맞춰 옥타브를 가리는 '배음 맞춤', 5kHz 위 신호 제외 |
| A. de Cheveigné & H. Kawahara, "YIN, a fundamental frequency estimator" (2002) | 논문 | 차이 함수, 누적 평균 정규화, 첫 골짜기 선택, 포물선 보간 |
| P. McLeod & G. Wyvill, "A Smarter Way to Find Pitch" (MPM, 2005) / ianprime0509/pitchy | 논문 / MIT·0BSD | 신뢰도(clarity)로 약한 신호를 거르는 방식 |
| H. Fletcher, 피아노·현의 비조화성 모델 fₖ = k·f₀·√(1+Bk²) | 논문 | 여러 배음으로 기음과 비조화 계수 B 추정 |
| 위상 보코더(phase vocoder) 주파수 추정 | 일반 신호처리 기법 | 두 조각의 위상 차이로 배음 주파수 정밀 측정 |

GPL·AGPL 라이선스인 TarsosDSP, Essentia, aubio의 코드는 사용하지 않았습니다.

## 글꼴
- Pretendard (SIL OFL 1.1) — fonts/OFL-Pretendard.txt
- Manrope (SIL OFL 1.1) — fonts/OFL-Manrope.txt
