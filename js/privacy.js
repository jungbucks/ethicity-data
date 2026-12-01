/*
 * 목적 밖 개인정보 카드(설계 docs/specs/2026-11-08-data-purpose-design.md ①) — 순수 모듈, node로 단위 테스트.
 * 개인정보 카드 = 그 임무의 흔한 종류 카드 하나에 privateId를 붙인 것. 진짜 종류(key)는 그대로라서
 *   가린 카드는 그 종류의 정상 카드로 센다(판정·개수는 손대지 않음). 처리 방법(fix): 'mask' 가리기 / 'remove' 빼기.
 * 임무 데이터: mission.privacy = { on, cards: [{ id, key, fix, at, art, mask: [{ x, y, w, h, look }] }] }
 *   on = false면 아무 카드도 표시하지 않는다(1·2 임무는 카드가 모두 사진이라, 사진이 오기 전엔 꺼 둔다 — 그림 방식 차이가 단서가 되지 않게).
 * 코스 표시(mark): 코스를 다 만든 뒤 난수 없이 고른다 → 카드 자리·uid·벽은 그대로, privateId 필드만 늘어난다. 첫 판 코스에만.
 * 제출(check): 처리하지 않은 카드가 있으면 'unhandled'(어느 카드인지 말하지 않음), 빼야 하는 카드를 가렸으면 'mustRemove'.
 * 문구는 임무마다 바꿀 수 있다: mission.privacy.text = { blockUnhandled, inspectNote, noPrivate, … }(없는 키는 공통 TEXT) — DR.Privacy.text(mission, key).
 * ⚠️ 문장(TEXT)은 교사 검수 전 초안.
 */
(function (root) {
  'use strict';

  var FROM = 0.15; // 코스 앞 15%에는 두지 않는다(가짜 카드와 같은 기준 — 잡기를 익힌 뒤)

  var TEXT = {
    blockUnhandled: '잠깐, 개인정보가 담긴 사진이 학습 자료에 들어가려 해.',
    blockUnhandled2: '이대로는 승인 못 해. 검수에서 다시 살펴봐.',
    // 일부만 가렸을 때({n} = 남은 장 수, {kind} = 남은 카드에 붙은 이름표 — '스마트폰') — 같은 말로 또 막으면 "가렸는데 또 있다고 한다"로 보였다(2026-11-10).
    //   어느 종류인지까지만 말한다(어느 카드인지는 말하지 않음, 플레이테스트 2026-11-12)
    blockMore: '잘 가린 사진도 있어. 개인정보가 담긴 사진이 {kind} 사진 중에 아직 {n}장 더 있어.',
    // 빼서 줄였을 때(가린 카드는 없는데 지난번보다 남은 장 수가 줄었다 — 2 임무처럼 빼야 하는 카드, 2026-11-14): 칭찬 말머리 없이 남은 장 수와 종류만.
    //   전에는 한 장만 빼고 다시 내면 처음과 똑같은 두 줄이라 '뺐는데 또 같은 말'로 보였다
    blockMoreRemoved: '개인정보가 담긴 사진이 {kind} 사진 중에 아직 {n}장 더 있어.',
    // 종류를 듣고도 그대로 다시 냈을 때 둘째 줄 — 검수로 돌아가면 그 종류 카드의 테두리를 잠깐 밝힌다(ui-inspect opts.look)
    blockLook: '검수로 돌아가면 {kind} 사진 테두리를 잠깐 밝혀 둘게. 그 안에서 찾아봐.',
    blockMustRemove: '얼굴을 가려도 이 사진에는 누가 버렸는지 기록이 남아.',
    blockMustRemove2: '이 사진은 가리는 걸로 안 돼. 빼야 해.',
    noPrivate: '이 사진엔 가릴 개인정보가 없어.',
    wasted: '가렸으면 살려 쓸 수 있었어.',
    inspectNote: '개인정보가 있는 사진은 눌러서 중요한 정보를 가려야 해요.',
    maskButton: '가리기',
    unmaskButton: '가린 것 되돌리기',
    maskedTag: '가림',
    // 임무 완료 요약 한 줄(플레이테스트 2026-11-18 P1-10, summaryLine) — ⚠️ 교사 검수 대기
    sumMask: '개인정보 가리기: 담은 {got}장 중 {masked}장 가림',
    sumMaskRemoved: ' · {removed}장 뺌',
    sumRemoveOnly: '개인정보 빼기: 담은 {got}장 중 {removed}장 뺌',
    sumNone: '개인정보 가리기: 담은 카드 없음'
  };

  // 임무별 문구: mission.privacy.text[key]가 있으면 그것, 없으면 공통 TEXT(2026-11-10 — 4 임무는 '사진'이 아니라 '답안지'이고, 개인정보가 '학생 이름'임을 말해 준다)
  function text(mission, key) {
    var own = mission && mission.privacy && mission.privacy.text;
    return own && own[key] ? own[key] : TEXT[key];
  }

  function on(mission) { return !!(mission && mission.privacy && mission.privacy.on && mission.privacy.cards && mission.privacy.cards.length); }
  function defs(mission) { return on(mission) ? mission.privacy.cards : []; }
  function def(mission, id) {
    var list = (mission && mission.privacy && mission.privacy.cards) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // 코스(Stream.build 결과, z 순 정렬)에 개인정보 카드를 표시한다 — 그 종류 카드 중 앞 15% 밖, at 비율 자리
  function mark(mission, course) {
    defs(mission).forEach(function (d) {
      var cands = course.items.filter(function (it) { return it.kind === 'card' && it.key === d.key && !it.privateId && it.z >= course.length * FROM; });
      if (!cands.length) return;
      var at = d.at === undefined ? 0.5 : d.at;
      cands[Math.min(cands.length - 1, Math.floor(cands.length * at))].privateId = d.id;
    });
    return course;
  }

  // 가린 카드의 설명 한 줄(카드 데이터 why — 3 임무 행인 얼굴, 2026-12-02). 가리지 않았거나 why가 없으면 ''
  function maskedWhy(mission, card) {
    var d = card && card.masked && card.privateId && def(mission, card.privateId);
    return (d && d.why) || '';
  }
  function canMask(mission, card) { return !!(card && card.privateId && def(mission, card.privateId)); }
  // 가리기 누름: 개인정보 카드면 가림/되돌림을 바꾸고 지금 가렸는지 돌려준다. 아니면 false(아무것도 안 바뀜)
  function toggleMask(mission, card) {
    if (!canMask(mission, card)) return false;
    if (card.masked) { delete card.masked; return false; }
    card.masked = true;
    return true;
  }

  function check(mission, bag) {
    if (!on(mission)) return { ok: true, reason: null, open: 0, handled: 0 };
    // open = 아직 처리하지 않은 장 수, handled = 가려서 처리한 장 수(가리기로 되는 카드만) — 일부만 가렸을 때 감독관이 남은 장 수를 말한다
    var must = false, open = 0, handled = 0;
    (bag || []).forEach(function (c) {
      var d = c.privateId ? def(mission, c.privateId) : null;
      if (!d) return;
      if (d.fix === 'remove') { if (c.masked) must = true; else open++; }
      else if (c.masked) handled++; else open++;
    });
    if (must) return { ok: false, reason: 'mustRemove', open: open, handled: handled };
    if (open) return { ok: false, reason: 'unhandled', open: open, handled: handled };
    return { ok: true, reason: null, open: 0, handled: handled };
  }

  // 아직 처리하지 않은 개인정보 카드(가방 항목 그대로, check의 open과 같은 기준) — 감독관이 '어느 종류'인지 말할 때 쓴다(app.js askSupervisor, 2026-11-12)
  function openCards(mission, bag) {
    return (bag || []).filter(function (c) { return !!(c.privateId && def(mission, c.privateId)) && !c.masked; });
  }

  // 가방에 든 개인정보 카드 수(가렸든 아니든) — 빼서 줄였는지 볼 때 쓴다(app.js askSupervisor, 2026-11-14)
  function left(mission, bag) {
    return (bag || []).filter(function (c) { return !!(c.privateId && def(mission, c.privateId)); }).length;
  }

  // 첫 달리기 뒤 가방에 든 '가리기' 카드 id — 나중에 빠졌으면 "가렸으면 살려 쓸 수 있었어"
  function caught(mission, bag) {
    return (bag || []).filter(function (c) { var d = c.privateId && def(mission, c.privateId); return d && d.fix === 'mask'; })
      .map(function (c) { return c.id; });
  }
  function wasted(mission, caughtIds, bag) {
    var ids = {};
    (bag || []).forEach(function (c) { ids[c.id] = true; });
    return (caughtIds || []).filter(function (id) { return !ids[id]; }).length;
  }

  // 임무를 마칠 때의 개인정보 카드 셈(P1-10): got = 담은 장 수(첫 달리기 뒤 셈 gotAtStart와 마지막 가방 중 큰 쪽 — 개인정보 카드는 첫 판 코스에만 나온다),
  //   masked = 마지막 가방에서 가린 장 수, removed = 담았다가 뺀 장 수. 판정과는 상관없다
  function tally(mission, bag, gotAtStart) {
    var inBag = left(mission, bag), masked = (bag || []).filter(function (c) { return !!(c.privateId && def(mission, c.privateId)) && c.masked; }).length;
    var got = Math.max(gotAtStart || 0, inBag);
    return { got: got, masked: masked, removed: got - inBag };
  }
  // 임무 완료 요약의 한 줄 — 개인정보 카드가 없는 임무는 null. 가리기로 되는 카드가 있으면 '가리기', 빼기만 되는 임무(2 임무 얼굴)는 '빼기'
  function summaryLine(mission, t) {
    if (!on(mission)) return null;
    var fill = function (s) { return s.replace('{got}', t.got).replace('{masked}', t.masked).replace('{removed}', t.removed); };
    if (!t.got) return TEXT.sumNone;
    var maskable = defs(mission).some(function (d) { return d.fix === 'mask'; });
    if (!maskable) return fill(TEXT.sumRemoveOnly);
    return fill(TEXT.sumMask) + (t.removed ? fill(TEXT.sumMaskRemoved) : '');
  }

  var api = { TEXT: TEXT, text: text, on: on, defs: defs, def: def, mark: mark, maskedWhy: maskedWhy, canMask: canMask, toggleMask: toggleMask, check: check, openCards: openCards, left: left, caught: caught, wasted: wasted, tally: tally, summaryLine: summaryLine };
  root.DR = root.DR || {};
  root.DR.Privacy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
