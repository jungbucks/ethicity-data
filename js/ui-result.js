/*
 * 결과(기획서 §4.5) — 복구된 AI가 브리핑 장면을 하나씩 판정하는 모습을 그림 + 짧은 문구로.
 * 실패는 두 종류(불편/위험)로 구분하고, 문구는 "우리가 넣은 데이터에는 ○○가 없었다/부족했다"(가진 개수로) 형식. 숫자 정확도 없음.
 */
(function (root) {
  'use strict';

  var DR = root.DR;
  function el() { return DR.UI.el.apply(null, arguments); }

  // 칩 문구는 임무마다 mission.outcomeText로 덮어쓴다(없으면 이 기본 문구)
  var OUTCOME = {
    pass: { text: '제대로 판단했다', cls: 'ok' },
    inconvenience: { text: '멀쩡한 길을 막았다 · 불편', cls: 'warn' },
    danger: { text: '잠긴 길을 통과시켰다 · 위험', cls: 'danger' }
  };

  // opts.passedBefore = 바로 앞 제출에서 통과한 장면 id(app.js judgeAndShow) — 장면별 학생 대사(story.sceneClient)가 그 장면은 되풀이하지 않는다
  function result(mission, judged, done, opts) {
    opts = opts || {};
    var screen = document.getElementById('screen-result');
    var byCombo = {};
    mission.scenes.forEach(function (s) { s.combos.forEach(function (c) { byCombo[c.id] = c; }); });
    var i = 0;
    // 달리기 구역 순서로 보여 준다(판정 결과의 장면 번호는 그대로)
    var order = DR.UI.sceneOrder(mission).map(function (s) { return mission.scenes.indexOf(s); });
    // 2 임무: 컨베이어에서 그 장면의 잘못 간 물건(같은 판정 = 같은 결과)
    var sorted = mission.conveyor ? DR.Conveyor.sort(mission, judged) : mission.guide ? DR.Conveyor.sort(mission, judged, mission.guide)
      : mission.grading ? DR.Conveyor.sort(mission, judged, mission.grading) : [];
    var notes = DR.Judge.fixedNotes(mission, (DR.App.state && DR.App.state.bag) || [], judged);

    function show() {
      var r = judged.scenes[order[i]], s = mission.scenes[order[i]];
      var outcome = r.pass ? 'pass' : r.failKind;
      var chipKey = DR.Conveyor.outcomeKey(mission, r); // 모자람만으로 실패한 장면은 '…Short' 문구(3 임무 — 플레이테스트 2026-11-18 P0-1)
      // 이 장면에서 틀린 함으로 간 컨베이어 물건(문구가 아래 '잘못 간 물건' 목록과 같은 물건을 말하게) — 분류 보류(1 임무)는 문구가 따로라 뺀다
      var wrongHere = mission.conveyor && !mission.holdBin ? sorted.filter(function (it) { return it.scene === s.id && !it.correct; }) : [];
      var last = i === judged.scenes.length - 1;
      var art = DR.CardArt.scene(mission, s.id, outcome, 480);
      var parts = [
        el('p', { class: 'kicker', text: '결과 · ' + (i + 1) + '/' + judged.scenes.length + ' 장면' }),
        el('h2', { text: s.title }),
        el('img', { class: 'result-art' + (art.width !== art.height ? ' is-wide' : ''), src: art.toDataURL(), alt: s.title }), // 가로로 긴 그림(1 임무)은 높이를 사진에 맞춘다(P1-1)
        el('p', { class: 'chip chip-' + OUTCOME[outcome].cls, text: (mission.outcomeText && mission.outcomeText[chipKey]) || OUTCOME[outcome].text }),
        // 실제로 실패한 조합·원인 기준 문구(플레이테스트 2) — 컨베이어에서 잘못 간 물건이 둘 이상이면 전부 말한다(leadLine, 2 임무)
        el('p', { class: 'lead', text: DR.ResultLine.leadLine(mission, s, r, wrongHere) })
      ];
      // 빠진 조합: 문구 + 이번 가방의 숫자(붙은 설명표 기준)
      var counts = DR.Cards.labelCounts(mission, (DR.App.state && DR.App.state.bag) || []);
      r.missing.forEach(function (id) {
        var c = byCombo[id], shown = DR.UI.comboCount(mission, counts, c);
        // 문장은 바로 아래 보이는 개수로 고른다 — '없었다'와 '1장'이 같이 나오지 않게
        parts.push(el('p', { class: 'missing', text: DR.Judge.missingLine(mission, id, shown) }));
        parts.push(el('p', { class: 'missing-count', text: '이번 가방: ' + (mission.hideShapes ? c.what : DR.Cards.comboName(mission, c)) + ' ' + shown + '장 / 필요 ' + c.need + '장' }));
      });
      (notes[s.id] || []).forEach(function (t) { parts.push(el('p', { class: 'missing fixed-note', text: t })); });
      (r.contaminated || []).forEach(function (src) {
        // 원인 줄 뒤에 그 원인 때문에 잘못 간 물건('그래서 비닐봉지가 일반쓰레기 함으로 갔다.')
        var because = DR.ResultLine.becauseLine(mission, wrongHere.filter(function (it) { return it.cause === src; }));
        parts.push(el('p', { class: 'missing contam', text: DR.Judge.contaminationLine(mission, src, (r.lingering || []).indexOf(src) >= 0) + (because ? ' ' + because : '') }));
      });
      // 어느 한 사진 탓이라고 못 짚는 물건(장면이 오염되면 같이 틀리는 것)
      var also = DR.ResultLine.alsoLine(mission, wrongHere.filter(function (it) { return String(it.cause).indexOf('contaminated:') === 0; }));
      if (also) parts.push(el('p', { class: 'missing contam-also', text: also }));
      var wrong = sorted.filter(function (it) { return it.scene === s.id && !it.correct; });
      if (wrong.length && mission.guide) {
        // 3 임무: 이 장면에서 옛 거리를 기준으로 안내한 질문
        var ql = el('ul', { class: 'result-wrong-list' });
        wrong.forEach(function (it) {
          var g = mission.guide.filter(function (x) { return x.id === it.id; })[0], t = DR.Conveyor.guideText(g, it);
          ql.appendChild(el('li', { text: '“' + g.q + '” → “' + t.wrong + '”' + (t.note ? ' — ' + t.note : '') }));
        });
        parts.push(el('div', { class: 'result-wrong' }, [el('h3', { text: '길 안내 시연에서 잘못 안내한 질문' }), ql]));
      } else if (wrong.length && mission.grading) {
        // 4 임무: 이 장면에서 잘못 채점한 답안지(학생이 쓴 낱말 → AI가 읽은 낱말·도장)
        var gr = el('div', { class: 'result-wrong-row' });
        wrong.forEach(function (it) {
          var g = mission.grading.filter(function (x) { return x.id === it.id; })[0];
          var gw = mission.cardTypes[g.art] && mission.cardTypes[g.art].art.word, cap = (gw || DR.Cards.labelShort(mission, g.chose)) + ' → ' + (it.bin === 'hold' ? '못 읽음 · 사람 채점' : DR.Cards.labelShort(mission, g.read) + ' · ✕');
          gr.appendChild(el('figure', null, [el('img', { src: DR.CardArt.card(mission, g.art, g.variant, 160).toDataURL(), alt: mission.cardTypes[g.art].name }), el('figcaption', { text: cap })]));
        });
        parts.push(el('div', { class: 'result-wrong' }, [el('h3', { text: '채점 시연에서 잘못 채점한 답안지' }), gr]));
      } else if (wrong.length && mission.holdBin) {
        // 1 임무: 보류된 물건 옆에 그 물건의 모습과 제출한 자료를 나란히(모습이 같은 물건은 한 번만)
        var hold = el('div', { class: 'result-wrong-row' }), seenArt = {};
        wrong.forEach(function (it) {
          if (seenArt[it.art]) return; seenArt[it.art] = true;
          var c = s.combos.filter(function (x) { return x.keys.indexOf(it.art) >= 0; })[0], have = DR.UI.comboCount(mission, counts, c);
          hold.appendChild(el('figure', null, [el('img', { src: DR.CardArt.card(mission, it.art, it.variant, 160).toDataURL(), alt: mission.cardTypes[it.art].name }), el('figcaption', { text: mission.cardTypes[it.art].name + ' · 제출한 자료 ' + have + '장' })]));
        });
        parts.push(el('div', { class: 'result-wrong' }, [el('h3', { text: '분류 보류로 남은 물건' }), hold]));
      } else if (wrong.length) {
        var row = el('div', { class: 'result-wrong-row' });
        wrong.forEach(function (it) {
          var name = DR.Cards.fakeDef(mission, it.art) ? DR.Cards.fakeDef(mission, it.art).name : mission.cardTypes[it.art].name;
          row.appendChild(el('figure', null, [el('img', { src: DR.CardArt.card(mission, it.art, it.variant, 160).toDataURL(), alt: name }), el('figcaption', { text: name + ' → ' + DR.Cards.labelText(mission, it.bin) + ' 함' })]));
        });
        parts.push(el('div', { class: 'result-wrong' }, [el('h3', { text: '컨베이어에서 잘못 간 물건' }), row]));
      }
      // 장면별 학생 반응(1 임무 — 플레이테스트 2026-11-24 P0-1·2): 이 장면 결과에 맞는 줄만. 앞선 제출에서 이미 통과한 장면은 대사 대신 한 줄
      var sc = DR.ResultLine.sceneClient(mission, s, r, opts.passedBefore);
      if (sc && sc.kept) parts.push(el('p', { class: 'note result-kept', text: sc.kept }));
      if (sc) sc.lines.forEach(function (l) { parts.push(DR.UI.line(l)); });
      if (outcome === 'danger') parts.push(DR.UI.line({ who: 'supervisor', text: mission.story.responsibility, face: 'worried' }));
      if (last) {
        // 가릴 수 있던 개인정보 카드를 뺐다(설계 2026-11-08 ①): 빼도 안전하지만, 가렸으면 그 종류 자료로 살렸다
        var st = DR.App.state || {};
        if (DR.Privacy.wasted(mission, st.privCaught, st.bag)) parts.push(DR.UI.line({ who: 'supervisor', text: DR.Privacy.TEXT.wasted, face: 'explain' }));
        if (judged.mislabeled.length) parts.push(el('p', { class: 'missing', text: '설명표를 다르게 붙인 "?" 카드 ' + judged.mislabeled.length + '장은 어느 장면의 데이터로도 쓰이지 못했다.' }));
        // 임무 전체 반응은 장면별 반응이 없는 임무만(2~4 임무 — 예전 그대로). 1 임무는 위의 장면별 줄 — 마지막 장면에 다른 장면 이야기를 붙이지 않는다
        var client = sc ? null : judged.allPass ? mission.story.clientPass : mission.story.clientFail;
        (client || []).forEach(function (l) { parts.push(DR.UI.line(l)); });
      }
      var next = el('button', { id: 'btn-next', class: 'btn btn-primary', type: 'button', text: last ? '계속' : '다음 장면' });
      next.addEventListener('click', function () {
        DR.Sfx.play('ui');
        if (last) { screen.innerHTML = ''; done(); } else { i++; show(); }
      });
      parts.push(el('div', { class: 'actions actions-sticky' }, [next])); // 주 버튼은 화면 아래에 붙어 첫 화면에 보인다(플레이테스트 2026-11-12)
      screen.innerHTML = '';
      screen.appendChild(el('div', { class: 'page' }, [el('div', { class: 'result-scene', 'data-scene': s.id, 'data-outcome': outcome }, parts)]));
      screen.scrollTop = 0;
    }

    DR.App.go('result');
    show();
  }

  // 불꽃에 HP를 다 잃었을 때 — 같은 코스를 처음부터 다시
  function knockout(onRetry) {
    var screen = document.getElementById('screen-knockout');
    screen.innerHTML = '';
    var btn = el('button', { id: 'btn-rerun', class: 'btn btn-primary', type: 'button', text: '다시 달리기' });
    btn.addEventListener('click', function () { DR.Sfx.unlock(); DR.Sfx.play('ui'); onRetry(); });
    screen.appendChild(el('div', { class: 'page page-center' }, [
      el('p', { class: 'kicker', text: '데이터 세계' }),
      el('h2', { text: '러너 연결이 끊겼다' }),
      el('p', { class: 'lead', text: '불꽃에 너무 많이 맞았다. 같은 코스를 처음부터 다시 달린다. 이번 판에 잡은 카드는 비워진다.' }),
      DR.UI.line({ who: 'supervisor', text: '괜찮아, 다시 접속하자. 불꽃은 빨간 경고가 뜬 레인을 피하면 돼.', face: 'happy' }),
      el('div', { class: 'actions' }, [btn])
    ]));
    DR.App.go('knockout');
  }

  // 3D 달리기 화면을 못 열었을 때(WebGL이 꺼진·막힌 컴퓨터, 리뷰 2026-11-18 #6) — 차분한 안내 + 돌아가기(브리핑·보충 준비)
  function no3d(onBack, backText) {
    var screen = document.getElementById('screen-no3d');
    screen.innerHTML = '';
    var btn = el('button', { id: 'btn-no3d-back', class: 'btn btn-primary', type: 'button', text: backText || '브리핑으로 돌아가기' });
    btn.addEventListener('click', function () { DR.Sfx.play('ui'); onBack(); });
    screen.appendChild(el('div', { class: 'page page-center' }, [
      el('p', { class: 'kicker', text: '데이터 세계' }),
      el('h2', { text: '이 컴퓨터에서는 달리기 화면을 열 수 없어요' }),
      el('p', { class: 'lead', text: '3D 화면을 켜지 못했어요. 지금까지 한 것은 그대로 저장돼 있어요.' }),
      el('p', { text: '선생님께 알려 주거나, 다른 브라우저(크롬·엣지)로 다시 열어 보세요.' }),
      el('div', { class: 'actions' }, [btn])
    ]));
    DR.App.go('no3d');
  }

  root.DR.UI.result = result;
  root.DR.UI.knockout = knockout;
  root.DR.UI.no3d = no3d;
})(window);
