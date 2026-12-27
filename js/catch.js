/*
 * 잡기 규칙(기획서 §4.2) — 카드는 닿기만 해선 안 들어가고 잡기를 눌러야 한다.
 * - 판정 구간: 닿기 catchLead초 전부터 닿은 뒤 catchLate초까지(넓게).
 * - 잡기 입력은 grabBuffer초 동안 들고 있다가, 그 사이 현재 레인에 잡을 카드가 생기면 잡는다
 *   (레인 이동 직전·직후에 누른 손 버릇 허용).
 * - '딱 맞게'(perfect)는 닿기 perfectWindow.early초 전 ~ 닿은 뒤 perfectWindow.late초. 연출·기록(js/flow.js)만 하고 판정에는 쓰지 않는다.
 */
(function (root) {
  'use strict';

  // 판정 구간은 거리로 고정한다(기준 속도 기준). 벽에 부딪혀 느려져도 구간이 줄어들지 않게 —
  // 드문 카드는 벽 바로 뒤에 있어서, 속도 비례면 부딪히는 순간 빛나던 카드를 못 잡았다.
  function reach(speed, cfg) { return Math.max(speed, cfg.baseSpeed); }

  function phase(item, runnerZ, speed, cfg) {
    var d = item.z - runnerZ, v = reach(speed, cfg);
    if (d < -v * (cfg.catchLate || 0)) return 'passed';
    return d <= v * cfg.catchLead ? 'active' : 'far';
  }

  // 지금 잡으면 '딱 맞게'인가 — 카드 테두리 색(run-feedback)도 이것으로 바꾼다
  function isPerfect(item, runnerZ, speed, cfg) {
    var d = item.z - runnerZ, v = reach(speed, cfg), w = cfg.perfectWindow;
    return d <= v * w.early && d >= -v * w.late;
  }

  function grabber(cfg) {
    var pressedAt = null;
    return {
      press: function (now) { pressedAt = now; },
      pending: function () { return pressedAt !== null; },
      update: function (s) {
        if (pressedAt !== null && s.now - pressedAt > cfg.grabBuffer) pressedAt = null;
        if (pressedAt === null) return null;
        if (s.bagCount >= s.bagMax) { pressedAt = null; return { full: true }; }
        var best = null;
        for (var i = 0; i < s.items.length; i++) {
          var it = s.items[i];
          if (it.kind !== 'card' || it.lane !== s.lane || s.taken.has(it.uid)) continue;
          if (phase(it, s.runnerZ, s.speed, cfg) !== 'active') continue;
          if (!best || it.z < best.z) best = it;
        }
        if (best) {
          pressedAt = null;
          return { item: best, perfect: isPerfect(best, s.runnerZ, s.speed, cfg) };
        }
        return null;
      }
    };
  }

  // 벽 페널티: grabbed(이번 달리기에 담은 카드, 담은 순서)에서 penalty.drop장을 빼서 돌려준다. 비어 있으면 빈 목록
  function dropCards(grabbed, penalty) {
    var lost = [];
    for (var n = 0; n < penalty.drop && grabbed.length; n++) lost.push(penalty.pick === 'first' ? grabbed.shift() : grabbed.pop());
    return lost;
  }

  var api = { phase: phase, reach: reach, isPerfect: isPerfect, grabber: grabber, dropCards: dropCards };
  root.DR = root.DR || {};
  root.DR.Catch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
