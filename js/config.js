/*
 * 조정값 — 손맛·판정 수치를 한 곳에 모은다(기획서 "초기값"에서 시작, 첫 팀 플레이 뒤 조정).
 * 실제 AI 성능 모형이 아니라 게임 조정값이다.
 */
(function (root) {
  'use strict';

  var config = {
    baseSpeed: 16,          // m/s — 코스 z 좌표의 기준 속도
    speedRamp: 0.25,        // 코스 끝까지 최대 +25%
    laneWidth: 2.4,         // m
    catchLead: 0.7,         // s — 닿기 이만큼 전부터 잡을 수 있다(판정 구간)
    catchLate: 0.12,        // s — 닿은 직후에도 이만큼은 잡힌다(닿는 순간 누르는 손 버릇)
    perfectWindow: { early: 0.18, late: 0.12 }, // s — 닿기 전·닿은 뒤 이 안에 잡으면 '딱 맞게'(연출·기록만, 판정 아님). 2026-12-27: ±0.08 → 테두리가 카드에 닿는 때를 보고 누를 수 있게 넓힘
    // 흐름(js/flow.js — 연출·소리·기록만): steps = 딱 맞게 잡은 수가 여기 닿으면 길이 한 단계 밝아짐 · fov = 3단계에서 넓어지는 화각(도, 세로 화면) · minCatches = 이만큼은 잡아야 기록(첫 시험은 mission.flowMin)
    flow: { steps: [3, 6, 10], fov: 7, fovPortrait: 4, minCatches: 10 },
    grabBuffer: 0.15,       // s — 잡기 입력을 이만큼 들고 있는다(레인 이동 직전·직후 허용)
    laneMoveSec: 0.12,      // s — 레인 한 칸 옮겨 가는 시간(화면 보간, 벽 간격 계산에도 쓴다)
    wallSlow: { factor: 0.5, seconds: 1 },  // 벽·불꽃 충돌 감속
    wallPenalty: { drop: 1, pick: 'last', invuln: 0.5 },  // 벽에 부딪히면 가방에서 잃는 카드 — 장 수·고르는 법('last' 최근 / 'first' 처음)·다시 안 잃는 시간 s
    hp: 3,                  // 불꽃에 이만큼 맞으면 연결이 끊겨 그 달리기를 처음부터
    fire: { warn: 1.2, speed: 14, invuln: 1 },  // 경고 s · 날아오는 속도 m/s · 맞은 뒤 무적 s
    rareWallGapSec: [[0, 2.0], [0.4, 1.2], [0.75, 0.6]],  // [코스 진행 비율, s] — 드문 카드 앞 벽까지 시간. 그 비율부터 다음 칸 전까지(거리 = 그 지점 속도 × 초)
    cardStaggerSec: 0.3,    // s — 한 줄에 카드가 두 장이면 한 장은 이만큼 뒤에(드문+흔한 줄이면 흔한 카드, 거리 = 그 지점 속도 × 초). 나란히 같은 거리에 오지 않게(2026-11-08 사용자 결정, 모든 임무)
    // "지지직"(연출만, js/glitch.js): 잡기 구간 clearSec초 전부터 완전히 선명 · period초마다 on초만 켜짐(1초에 3번 이하 — 깜빡임 안전). 비율은 임무 glitchRate
    glitch: { clearSec: 1.0, period: 0.5, on: 0.16 },
    bagFullRush: { speed: 1.5 },  // 가방이 차면 결승선까지 이 배수로 달린다(카드를 잃으면 원래 속도)
    finish: { gate: 3, slow: 1.2, fade: 0.8, fadeIn: 0.4, flash: 0.5, reducedFade: 0.3, skipAfter: 0.3,  // s — 결승 게이트 보이는 구간·감속·어두워짐·다음 화면 밝아짐·HP 0 빨간 플래시·움직임 줄이기 페이드·건너뛰기 허용 시작
      gateFade: 0.3,  // 결승선을 지난 뒤 지나온 게이트가 흐려져 사라지는 시간 s(4 임무 휴대폰에서 카메라가 게이트 현수막에 덮이던 것)
      stars: { at: [0.1, 0.4, 0.7], count: 6, life: 0.7, height: 2.5 } },  // 축하 별(2026-11-26): 결승선을 지난 뒤 터지는 시각 s(감속 slow 안) · 한 번에 별 수 · 별 하나가 떠 있는 시간 s · 주인공 머리 위 높이 m
    swipeMin: 30,           // px
    maxDt: 0.05,            // s — 프레임 간격 상한(탭 전환 뒤 건너뛰기 방지)
    ambiguousWeight: 2,     // 올바르게 분류한 "?" 카드는 2장 몫
    fakeLimit: 2,           // 한 장면에 이름표가 틀린 카드가 이만큼 쌓이면 오염(실패)
    conveyor: { step: 0.8 }, // s — 결과 컨베이어(1·2 임무)에서 물건 하나가 함까지 가는 시간(2배속은 절반). 1.2 → 0.8(2026-11-08 사용자 요청)
    // s — 도시 복구 화면 "이어지는" 연출(feedback2 2026-11-08): 케이블 빛이 늘어남 → 새 구역이 아래→위로 열림 → 반짝 → 문구 페이드 → [계속]은 문구 뒤 button초.
    //   wait = 그림 두 장이 이만큼 안에 안 읽히면 연출 없이 끝 상태. cableY = 그림 속 데이터 케이블 높이(비율 — 받은 그림을 재 보니 94%, 지시서는 "약 88%")
    city: { line: 0.4, reveal: 0.6, flash: 0.3, text: 0.3, button: 0.8, wait: 1.5, cableY: 0.94 },
    maxPixelRatio: 1.25,    // 달리기 3D 화소 비율 상한(기기 DPR이 커도 이 이상 그리지 않음). ?low=1이면 1, 계단 다듬기 끔(저사양 모드)
    maxSupplements: 2,
    supplementFreeSlots: 6,
    randomSeed: false       // true면 시작할 때마다 코스가 바뀐다
  };

  root.DR = root.DR || {};
  root.DR.config = config;
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
})(typeof window !== 'undefined' ? window : globalThis);
