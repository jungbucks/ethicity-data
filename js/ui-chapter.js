/*
 * 챕터 끝(설계 docs/specs/2026-11-08-data-purpose-design.md ②) — 1~4 임무를 마친 뒤 한 번에 한 단계씩:
 *   1/3 다른 용도 요청(메시지로 옴 — 새 초상 없이) → 셋 중 고르기, 피드백 한 줄, 다시 고를 수 있음(처음·마지막 선택 저장)
 *   2/3 이번 임무 개념 질문 하나(고르기, 피드백 한 줄)
 *   3/3 짧은 생각 쓰기(문장 틀, 비워도 넘어감, 입력마다 저장)
 * 자리(app.js finishMission): 1~3 임무 = 마지막 대화 뒤·도시 복구 화면 전 / 4 임무 = 재연결 5/5 뒤·의뢰인 대사 전.
 * 저장: DR.App.records[임무].chapter = { req: { first, last }, concept: { first, last }, note } → DR.Save.setRecord('처음부터'에서 지워짐).
 *   같은 임무를 다시 깨면 이전 답을 채운 채 다시 보여 준다(처음 선택은 처음 값 그대로).
 * 이어하기(리뷰 2026-11-10 ③): opts.step = 시작할 단계(1~3, 앞 단계 답이 없으면 그 단계로 물러남), opts.onStep(n) = 단계가 바뀔 때마다 —
 *   app.js runEnding이 저장(DR.Save.setEnding)해 두었다가 도중에 나간 뒤 그 단계로 돌아온다.
 * 점수는 매기지 않는다. ⚠️ 문장(여기 TEXT·임무 파일 chapterEnd)은 교사 검수 전 초안 — noteStore(저장 안내, 2026-11-18)도.
 */
(function (root) {
  'use strict';

  var DR = root.DR;
  function el() { return DR.UI.el.apply(null, arguments); }

  var TEXT = {
    kicker: '챕터 끝',
    title: '모은 데이터, 어디에 쓸까?',
    guide: '새 메시지가 왔습니다. 우리가 모은 데이터를 다른 데 쓰자는 요청입니다.',
    from: '새 메시지',
    ask: '어떻게 답할까?',
    again: '다른 답도 골라 볼 수 있어.',
    conceptTitle: '이번 임무 다시 보기',
    noteTitle: '짧게 남기기',
    noteHelp: '문장 틀을 채워 써 보자. 비워도 괜찮아.',
    // 쓰기 전에 저장 방식과 지우는 곳을 알린다(보안 검토 2026-11-18 #2 — 공용 PC에서 실명 같은 걸 적기 전에). 지우는 버튼 = 타이틀 '처음부터'·'처음부터 다시'(ui-shell startChoice)
    noteStore: "이 답은 이 컴퓨터의 브라우저에 저장돼. 처음 화면의 '처음부터'로 지울 수 있어.",
    saved: '저장했어',
    saveFail: '저장하지 못했어. 지금 이 탭에만 남아 있어.', // 저장소가 막혔거나 꽉 참(리뷰 2026-11-10 ⑥) — 입력은 막지 않는다
    next: '다음',
    done: '마치기',
    sumReq: '다른 용도 요청: ',
    sumHint: '생각해 볼 점: 모은 목적 밖으로 쓰는 일인지', // 임무 완료 요약에서 마지막 선택 아래 한 줄(플레이테스트 2026-11-12) — 점수·정오 표시 아님, 임무마다 chapterEnd.hint로 바꿀 수 있다
    sumFirst: '처음엔 ',
    sumConcept: '개념 질문: ',
    sumRight: '맞힘',
    sumRightAgain: '다시 골라 맞힘', // 처음엔 다른 답을 골랐다가 바꿔 맞힘(교사가 볼 기록 — 플레이테스트 2026-11-24 P2-1)
    sumAgain: '다시 생각해 보기',
    sumNote: '내 생각: ',
    sumEmpty: '비워 둠',
    sumNone: '고르지 않음'
  };

  // 선택지: best = 정답(초록 테두리 is-best), partial = 부분 정답(노란 테두리 is-partial, 2026-12-02 — 동의 받기·2 임무 거절처럼 틀리진 않았지만 가장 좋은 답은 아닌 것)
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

  // 임무 완료 요약(#outro-summary)에 붙일 줄
  function summary(mission, data) {
    var ce = mission.chapterEnd;
    if (!ce) return [];
    var last = find(ce.choices, data.req.last), first = find(ce.choices, data.req.first);
    var req = last ? last.short + (first && first !== last ? ' (' + TEXT.sumFirst + first.short + ')' : '') : TEXT.sumNone;
    var c = find(ce.concept.choices, data.concept.last), c0 = find(ce.concept.choices, data.concept.first);
    return [
      // 고른 답이 있을 때만 '생각해 볼 점' 한 줄을 같은 칸 아래에(ui-story outro가 { text, hint }를 그린다)
      last ? { text: TEXT.sumReq + req, hint: ce.hint || TEXT.sumHint } : TEXT.sumReq + req,
      TEXT.sumConcept + (c ? (c.correct ? (c0 && c0 !== c ? TEXT.sumRightAgain : TEXT.sumRight) : TEXT.sumAgain) : TEXT.sumNone),
      TEXT.sumNote + (data.note && data.note.trim() ? data.note.trim() : TEXT.sumEmpty)
    ];
  }

  function chapter(mission, opts, done) {
    opts = opts || {};
    var ce = mission.chapterEnd, id = mission.id;
    var data = DR.Save.chapterOf(DR.App.records, id);
    // 지금 선택지에 없는 id(옛 저장 — 2 임무 요청을 바꾸며 없어진 'consent', 2026-12-02)는 답 없음으로 본다 → 그 단계부터 다시 고른다
    if (!find(ce.choices, data.req.first)) data.req.first = null;
    if (!find(ce.choices, data.req.last)) data.req.last = null;
    if (!find(ce.concept.choices, data.concept.first)) data.concept.first = null;
    if (!find(ce.concept.choices, data.concept.last)) data.concept.last = null;
    var screen = document.getElementById('screen-chapter');

    // 저장 결과를 돌려준다 — 실패했는데(저장소 막힘·용량) '저장했어'라고 하지 않게(리뷰 2026-11-10 ⑥). 메모리(DR.App.records)에는 늘 남는다
    var saveOk = true;
    function save() {
      var rec = DR.App.records[id] || {};
      rec.chapter = { req: { first: data.req.first, last: data.req.last }, concept: { first: data.concept.first, last: data.concept.last }, note: data.note };
      DR.App.records[id] = rec;
      saveOk = DR.Save.setRecord(id, rec) === true;
      return saveOk;
    }
    // 고르기 단계: 방금 고른 것이 저장되지 않았을 때만 한 줄(다시 저장되면 사라진다)
    function failNote() { return saveOk ? null : el('p', { id: 'ch-save-fail', class: 'note ch-saved is-fail', role: 'status', text: TEXT.saveFail }); }
    function pick(slot, cid) {
      if (!data[slot].first) data[slot].first = cid;
      data[slot].last = cid;
      save();
    }

    function head(step, title) {
      return [
        el('p', { class: 'kicker', text: TEXT.kicker + ' · ' + mission.title }),
        el('p', { class: 'ch-step', text: step + '/3' }),
        el('h2', { text: title })
      ];
    }
    function choiceList(list, cls, slot, onPick) {
      var group = el('div', { class: 'ch-choices', role: 'group' });
      list.forEach(function (c, i) {
        var b = el('button', { class: 'btn ch-btn ' + cls, type: 'button', 'data-choice': c.id, 'aria-pressed': data[slot].last === c.id ? 'true' : 'false' }, [
          el('span', { class: 'ch-mark', 'aria-hidden': 'true', text: String.fromCharCode(65 + i) }), el('span', { text: c.text })
        ]);
        b.addEventListener('click', function () { DR.Sfx.play('ui'); pick(slot, c.id); onPick(c.id); });
        group.appendChild(b);
      });
      return group;
    }
    function nextBtn(id2, text, enabled, onClick) {
      var b = el('button', { id: id2, class: 'btn btn-primary', type: 'button', text: text });
      b.disabled = !enabled;
      b.addEventListener('click', function () { DR.Sfx.play('ui'); onClick(); });
      return b;
    }

    // 같은 단계에서 다시 고르면 그 자리 그대로(스크롤·포커스 유지 — 좁은 화면에서 위로 튀지 않게)
    function show(step, focusChoice) {
      var same = screen.getAttribute('data-step') === String(step), keep = same ? screen.scrollTop : 0;
      if (!same && opts.onStep) opts.onStep(step); // 새 단계에 들어섬 → 이어하기 자리
      screen.innerHTML = '';
      screen.setAttribute('data-step', String(step));
      var parts;
      if (step === 1) {
        var chosen = find(ce.choices, data.req.last);
        var original = find(ce.choices, data.req.first);
        parts = head(1, TEXT.title).concat([
          DR.UI.line({ who: 'guide', text: TEXT.guide, face: 'explain' }),
          el('div', { class: 'ch-message', role: 'article', 'aria-label': TEXT.from + ': ' + ce.from }, [
            el('p', { class: 'ch-from' }, [el('span', { class: 'ch-dot', 'aria-hidden': 'true' }), el('span', { text: TEXT.from + ' · ' }), el('b', { text: ce.from })]),
            el('p', { class: 'ch-body', text: ce.message })
          ]),
          el('h3', { class: 'ch-ask', text: TEXT.ask }),
          choiceList(ce.choices, 'ch-choice', 'req', function (cid) { show(1, cid); }),
          el('p', { id: 'ch-feedback', class: 'ch-feedback' + (chosen && chosen.best ? ' is-best' : '') + (chosen && chosen.partial ? ' is-partial' : ''), role: 'status', text: chosen ? chosen.feedback : '' }),
          chosen && original && original !== chosen ? el('details', { class: 'ch-again', id: 'ch-compare' }, [
            el('summary', { text: '처음 선택과 비교하기 · ' + original.short }),
            el('p', { class: 'note', text: original.feedback })
          ]) : chosen ? el('p', { class: 'note ch-again', text: TEXT.again }) : null,
          failNote(),
          el('div', { class: 'actions' }, [nextBtn('btn-ch-next', TEXT.next, !!chosen, function () { show(2); })])
        ]);
      } else if (step === 2) {
        // 질문 글은 첫 제출에서 처음 실패한 조합으로(DR.ResultLine.conceptFor — 1 임무 '뒷면 스마트폰 사진을 모으지 않으면…', 플레이테스트 2026-11-24 P0-3).
        //   실패가 없었거나 틀이 없는 임무는 데이터 그대로. 선택지 id·정답은 같다
        var rec = DR.App.records[id] || {}, q = DR.ResultLine.conceptFor(mission, rec.firstFails) || ce.concept, got = find(q.choices, data.concept.last);
        parts = head(2, TEXT.conceptTitle).concat([
          el('p', { class: 'lead ch-question', text: q.question }),
          choiceList(q.choices, 'ch-concept', 'concept', function (cid) { show(2, cid); }),
          el('p', { id: 'ch-concept-feedback', class: 'ch-feedback' + (got && got.correct ? ' is-best' : ''), role: 'status', text: got ? got.feedback : '' }),
          failNote(),
          el('div', { class: 'actions' }, [nextBtn('btn-ch-next', TEXT.next, !!got, function () { show(3); })])
        ]);
      } else {
        var area = el('textarea', { id: 'ch-note', class: 'ch-note', rows: '4', maxlength: '300', 'aria-describedby': 'ch-frame ch-note-help ch-note-store' });
        area.value = data.note || '';
        var status = el('p', { id: 'ch-saved', class: 'note ch-saved', role: 'status', text: '' });
        // 저장됐을 때만 '저장했어'. 안 됐으면 탭에만 남아 있다고 알린다 — 글은 그대로 두고 계속 쓸 수 있다(다음 입력에서 다시 저장해 본다)
        area.addEventListener('input', function () {
          data.note = area.value;
          var ok = save();
          status.textContent = ok ? TEXT.saved : TEXT.saveFail;
          status.classList.toggle('is-fail', !ok);
        });
        parts = head(3, TEXT.noteTitle).concat([
          el('label', { for: 'ch-note', id: 'ch-frame', class: 'ch-frame', text: ce.frame }),
          el('p', { id: 'ch-note-help', class: 'note', text: TEXT.noteHelp }),
          el('p', { id: 'ch-note-store', class: 'note', text: TEXT.noteStore }),
          area, status,
          el('div', { class: 'actions' }, [nextBtn('btn-ch-done', TEXT.done, true, function () { screen.innerHTML = ''; done(); })])
        ]);
      }
      screen.appendChild(el('div', { class: 'page ch-page' }, parts));
      screen.scrollTop = keep;
      if (focusChoice) { var fb = screen.querySelector('[data-choice="' + focusChoice + '"]'); if (fb) fb.focus(); }
    }

    DR.App.go('chapter');
    screen.removeAttribute('data-step');
    // 이어하기: 저장된 단계부터. 앞 단계 답이 남아 있지 않으면(저장 실패 등) 그 단계부터 다시
    var start = opts.step >= 1 && opts.step <= 3 ? Math.floor(opts.step) : 1;
    if (start > 1 && !data.req.last) start = 1;
    if (start > 2 && !data.concept.last) start = 2;
    show(start);
  }

  root.DR.UI.chapter = chapter;
  root.DR.UI.chapterSummary = summary;
  root.DR.UI.chapterText = TEXT;
})(window);
