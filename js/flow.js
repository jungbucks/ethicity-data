/*
 * 달리기 흐름(2026-12-27 사용자 승인 "잘 달린 보람") — 규칙만 있는 순수 모듈(node로 단위 테스트). 그리는 곳은 js/run-flow.js, 부르는 곳은 js/run3d.js.
 *   딱 맞게 잡기(DR.Catch perfect)를 할 때마다 흐름 +1. 흐름이 cfg.flow.steps에 닿을 때마다 길이 한 단계 밝아진다(0~3단계).
 *   - 카드를 그냥 보내거나 조금 일찍 잡아도 줄지 않는다 — '다 잡기'를 부추기지 않게(무엇을 담을지는 러너가 고른다).
 *   - 노이즈 벽 = 한 단계 아래로(후반 드문 카드는 벽을 지나야 잡힌다 — 그 선택을 벌주지 않게 꺼뜨리지는 않는다). 불꽃 = 0.
 *   - 판정(DR.Judge)·코스·실제 속도와는 관계없다. 밝아진 길은 겉모습·소리뿐이다.
 * 기록 = 딱 맞게 잡은 비율(%). 장 수가 아니라 비율이라 많이 담는다고 좋아지지 않는다. 너무 적게 잡은 판(cfg.flow.minCatches 미만)은 기록하지 않는다.
 */
(function (root) {
  'use strict';

  function level(n, steps) { return steps.filter(function (s) { return n >= s; }).length; }
  function up(n) { return n + 1; }
  // 벽: 지금 단계의 바로 아래 단계가 시작되는 수로(1단계 이하면 0)
  function wall(n, steps) { var l = level(n, steps); return l >= 2 ? steps[l - 2] : 0; }
  function fire() { return 0; }

  function pct(perfects, catches) { return catches > 0 ? Math.round(perfects / catches * 100) : 0; }

  // 달리기 한 판 → 화면에 쓸 줄 거리. prevBest = 저장된 최고(없으면 null) · counted = 기록하는 달리기(첫 달리기 — 보충·연습은 false)
  function result(r, prevBest, minCatches, counted) {
    var p = pct(r.perfects, r.catches), ok = !!counted && r.catches >= minCatches, had = typeof prevBest === 'number';
    return { perfects: r.perfects, catches: r.catches, pct: p, recorded: ok, best: ok ? Math.max(had ? prevBest : 0, p) : (had ? prevBest : null),
      isNew: ok && had && p > prevBest, first: ok && !had };
  }

  // 다시 할 때의 코스: 첫 판은 임무 seed 그대로, 그다음부터 mission.seeds(검증된 번호 — tests/flow.test)를 차례로
  function seedFor(mission, plays) {
    var list = [mission.seed].concat(mission.seeds || []);
    return list[Math.max(0, Math.floor(plays) || 0) % list.length];
  }

  var api = { level: level, up: up, wall: wall, fire: fire, pct: pct, result: result, seedFor: seedFor };
  root.DR = root.DR || {};
  root.DR.Flow = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
