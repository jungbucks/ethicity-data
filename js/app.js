/*
 * 흐름 상태 기계 — 화면(section) 전환과 임무 진행.
 * 튜토리얼: 프롤로그(프로필·독백) → 대화 → 브리핑 → 실기 미션 안내 → 달리기 → 결과(실패면 다시) → 시험관 → 1 임무
 * 연습(타이틀 연습 카드, 세이브가 있을 때): 브리핑부터, 저장을 건드리지 않고 → 시험관 → 타이틀
 * 1 임무: 대화 → 브리핑 → 달리기 → 검수 → 감독관 → 결과 → (실패) 보충 → … → 선배 → 마무리
 */
(function (root) {
  'use strict';

  var SCREENS = ['title', 'profile', 'story', 'briefing', 'run', 'inspect', 'supervisor', 'conveyor', 'guide', 'grade', 'result', 'prep', 'knockout', 'no3d', 'city', 'chapter', 'outro'];
  var DR = root.DR;
  var STATIC = ['title', 'run']; // HTML에 고정 구조가 있는 화면(비우지 않음)

  // 화면을 바꿀 때 포커스를 풀어 둔다 — 연타한 Space/Enter가 다음 화면 버튼을 눌러 브리핑·결과를 건너뛰지 않게
  function go(name) {
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
    SCREENS.forEach(function (s) {
      var el = document.getElementById('screen-' + s);
      if (!el) return;
      var show = s === name;
      // 떠난 화면: 그때그때 그리는 화면은 비우고(지난 임무 DOM·같은 id 버튼이 남지 않게), 고정 화면(타이틀·달리기)은 aria-hidden
      if (!show && !el.hidden && STATIC.indexOf(s) < 0) el.innerHTML = '';
      el.hidden = !show;
      if (show) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true');
    });
    App.screen = name;
    // 시작 화면 장면: 떠나면 멈추고 3D 정리(DR.TitleScene), 돌아오면 renderTitle이 다시 시작
    if (name !== 'title' && DR.TitleScene) DR.TitleScene.stop();
    if (name === 'title' && DR.Shell) DR.Shell.renderTitle();
    // 달리기 배경음악: 달리기 화면에서만 틀고, 떠나면 서서히 멈춘다(DR.Bgm)
    if (DR.Bgm) DR.Bgm.scene(name);
    // 튜토리얼 개·고양이 사진: 타이틀·브리핑 때 미리 받아 둔다(한 번만, 기다리지 않음 — 못 받으면 Canvas 그림)
    if (DR.CardArt && DR.CardArt.preloadPhotos && (name === 'title' || name === 'briefing' || name === 'run')) DR.CardArt.preloadPhotos();
    // 빛의 다리 그림(3 임무 = 낮 세트): 브리핑 때 미리 받기
    if (name === 'briefing' && App.state && DR.RunWorld) DR.RunWorld.preload(DR.Missions[App.state.mission]);
  }

  // 체크포인트: 화면 경계(브리핑·검수·결과·보충 준비 진입)에서만 저장 — 달리기 도중은 저장하지 않는다(P4)
  // 연습(state.practice)은 저장된 진행을 덮어쓰지 않는다
  function checkpoint(screen) {
    if (!App.state.practice) DR.Shell.saveNotice(DR.Save.checkpoint(screen, App.state, {retain:true}));
  }

  // 첫 판은 늘 임무의 정해진 코스(m.seed), 끝까지 달린 적이 있으면 다음 코스(m.seeds — 검증된 번호)로 바뀐다(js/flow.js seedFor)
  function seedFor(m) { return DR.config.randomSeed ? (Date.now() >>> 0) : DR.Flow.seedFor(m, DR.Save.runOf(m.id).plays); }

  // 달리기 한 판의 '딱 맞게' 기록(js/flow.js). counted = 임무의 첫 달리기(보충·연습은 이번 수만 보여 주고 남기지 않는다). App.state.run = 검수 화면 한 줄이 읽는 값(저장하지 않음)
  function noteRun(m, r, counted) {
    var prev = DR.Save.runOf(m.id);
    counted = counted && !App.state.practice;
    var res = DR.Flow.result(r, prev.best, m.flowMin || DR.config.flow.minCatches, counted);
    App.state.run = res;
    if (counted) DR.Save.setRun(m.id, { plays: prev.plays + 1, best: res.best });
  }

  // 달리기에서 잡은 카드 → 판정용 가방 항목
  function toBag(grabbed) {
    return grabbed.map(function (g) {
      if (g.key) return g.privateId ? { id: g.uid, key: g.key, privateId: g.privateId } : { id: g.uid, key: g.key };
      if (g.fakeId) return { id: g.uid, fakeId: g.fakeId };
      return { id: g.uid, ambiguousId: g.ambiguousId, assigned: undefined };
    });
  }

  // 달리기 한 판: course를 달리고 끝나면 onDone(새로 잡은 가방 항목)
  // reserve = 달리기 뒤에 들어올 카드 자리(4 임무 동기 카드) — 그만큼 가방 칸을 비워 둔다, need = 보충 누적 목표(DR.NeedGoal.plan — 보충 달리기만)
  // back = 3D 화면을 못 열 때(WebGL 꺼짐 — DR.Run.start가 false) 돌아갈 곳 { text: 버튼 글, go: 함수 } — 브리핑(첫 달리기)·보충 준비(보충 달리기).
  //   달리기 도중엔 저장하지 않으므로 저장된 진행은 그대로다(리뷰 2026-11-18 #6)
  function runCourse(m, course, bag, onDone, reserve, need, back) {
    go('run');
    App.course = course;
    var started = DR.Run.start(document.getElementById('run-stage'), {
      mission: m, course: course, bag: bag, bagMax: m.bag - (reserve || 0), reserve: reserve || 0, need: need || null,
      onEnd: function (r) {
        root.__runResult = r;
        // 화면 전환은 다음 틱에(달리기 루프 안에서 장면을 치우지 않게)
        setTimeout(function () {
          DR.Run.stop();
          // 불꽃에 HP를 다 잃으면 같은 코스를 처음부터(그 판에 잡은 카드는 비움, 시작 가방은 그대로)
          if (r.knockedOut) DR.UI.knockout(function () { runCourse(m, course, bag, onDone, reserve, need, back); });
          else { App.state.lost = r.lost.length; noteRun(m, r, !need); onDone(toBag(r.grabbed)); } // 잃은 카드는 가방에 없고, 검수 화면에 장 수만 남는다
        }, 0);
      }
    });
    if (started === false) { App.course = null; DR.UI.no3d(back.go, back.text); }
  }
  var BACK_BRIEFING = '브리핑으로 돌아가기';

  /* ---------- 도시 복구(설계 §7) ---------- */
  // 칸 수 = 튜토리얼 + 1~4 임무 중 깬 것(기록 기준, 0~5) — 타이틀 배지도 이것을 쓴다
  function cityCount() { return DR.Save.cityCount(App.records); }
  // step = DR.Save.cityStep(…) — null이면(칸이 늘지 않음) 건너뛴다
  //   켜질 구간 = 깬 임무(DR.Save.citySections — 플레이테스트 2026-11-18 P0-2), 숫자 = 지금 기록의 깬 수(고치기 전 저장된 4 임무 {to:5}도 바로잡힘)
  function cityScreen(m, step, done) {
    if (!step) { done(); return; }
    var to = cityCount(), add = DR.Save.citySection(m.id), sections = DR.Save.citySections(App.records);
    if (add < 0 || sections.indexOf(add) < 0) { to = step.to; sections = null; add = null; } // 구간이 없는 임무(옛 침수)는 예전처럼 칸 수로
    DR.UI.city({ from: Math.max(0, Math.min(step.from, to - 1)), to: to, line: m.cityLine || '', sections: sections, add: add }, done);
  }

  /* ---------- 튜토리얼 ---------- */
  function startTutorial() {
    var m = DR.Missions.tutorial;
    App.state = { mission: 'tutorial', bag: [], supplements: 0, firstTry: null, seed: seedFor(m) };
    DR.UI.opening(DR.Prologue.opening, tutorialBriefing);
  }
  // 연습: 세이브가 있을 때 타이틀 연습 카드 — 프롤로그 없이 브리핑부터, 끝나면 타이틀로
  function practiceTutorial() {
    var m = DR.Missions.tutorial;
    App.state = { mission: 'tutorial', bag: [], supplements: 0, firstTry: null, seed: seedFor(m), practice: true };
    tutorialBriefing();
  }
  function tutorialBriefing() {
    var m = DR.Missions.tutorial;
    checkpoint('briefing');
    DR.UI.briefing(m, function () { DR.UI.tutorialGoal(m, tutorialRun); });
  }

  function tutorialRun() {
    var m = DR.Missions.tutorial;
    var course = DR.Stream.build(m, DR.config, { seed: App.state.seed });
    runCourse(m, course, [], function (bag) {
      App.state.bag = bag;
      App.state.shownWrong = [];
      // 이름표가 틀린 카드를 하나도 안 가져왔으면 시험관의 연습 카드(가방·개수·판정 밖)로 같은 경험을 준다
      App.state.drill = bag.some(function (c) { return c.fakeId; }) ? null : { id: 'drill', fakeId: m.fakes[0].id };
      tutorialInspect();
    }, 0, null, { text: BACK_BRIEFING, go: tutorialBriefing });
  }
  function tutorialInspect() {
    var m = DR.Missions.tutorial, st = App.state;
    DR.UI.examInspect(m, st.bag, { drill: st.drill, lost: st.lost, run: st.run || null }, tutorialDemo);
  }
  function tutorialDemo() {
    var m = DR.Missions.tutorial, st = App.state;
    App.lastJudge = DR.Judge.exam(m, st.bag);
    DR.UI.examDemo(m, App.lastJudge, st, { onFix: tutorialInspect, onRetry: tutorialRun, onNext: tutorialPass });
  }
  function tutorialPass() {
    var m = DR.Missions.tutorial;
    // 도시 복구: 튜토리얼 기록을 남기기 전·후 칸 수(마무리 대화 뒤, 1 임무 도입 전에 0 → 1)
    var before = cityCount();
    // 완료·기록과 다음 재개 지점을 한 번에(튜토리얼 체크포인트는 비움 → 새로고침하면 '첫 번째 임무부터 이어하기'). 연습이면 저장된 임무 진행은 그대로
    DR.Shell.saveNotice(DR.Save.passTutorial());
    App.records.tutorial = { cleared: true };
    var step = DR.Save.cityStep('tutorial', before, cityCount());
    var r = App.lastJudge, lines = m.story.outro.map(function (l) { return Object.assign({}, l, { text: l.text.replace('{dog}', r.have.dog).replace('{cat}', r.have.cat) }); });
    // 합격 대화 뒤 그림(story.outroBg — {hero} = 고른 주인공의 시험장 장면)
    var tbg = m.story.outroBg ? m.story.outroBg.replace('{hero}', DR.Save.hero()) : null;
    DR.UI.dialogue(withBg(lines, tbg), function () {
      cityScreen(m, step, function () {
        if (!App.state.practice) { startMission('m1'); return; }
        // 연습 끝: 타이틀로(예전 튜토리얼 체크포인트는 passTutorial이 이미 비움)
        go('title');
      });
    });
  }

  /* ---------- 임무 ---------- */
  function newMission(m) {
    App.state = { mission: m.id, bag: [], supplements: 0, firstTry: null, firstFails: [], named: [], seed: seedFor(m), record: null, needRevealed: false, newIds: [],
      peer: 'none', peerPending: false, showdownPassed: false, privCaught: [] };
  }
  function startMission(id) {
    var m = DR.Missions[id];
    newMission(m);
    DR.UI.dialogue(withBg(m.story.intro, m.story.introBg), function () { missionBriefing(m); });
  }
  // 대화 배열 단위 기본 배경(임무 story.introBg·outroBg — 1·2 임무): 줄마다 bg를 붙인다(대화창은 bg 없는 줄에서 그림을 내리므로).
  //   줄에 bg가 따로 있으면 그 줄 것이 우선, 기본 배경이 없는 임무는 배열 그대로(3·4 임무 = 전과 같음)
  function withBg(lines, bg) {
    return bg ? lines.map(function (l) { return Object.assign({ bg: bg }, l); }) : lines;
  }
  // 이전 임무(next가 이 임무인 것)의 기록에 따른 브리핑 한 줄. 기록이 없으면(임무 고르기로 바로 들어옴) null
  function recordLineFor(m) {
    if (!m.story.recordLine) return null;
    var prev = Object.keys(DR.Missions).filter(function (k) { return DR.Missions[k].next === m.id; })[0];
    var rec = prev && App.records[prev];
    if (!rec) return null;
    return rec.firstTry ? m.story.recordLine.firstTry : m.story.recordLine.supplemented;
  }

  function missionBriefing(m) {
    checkpoint('briefing');
    DR.UI.briefing(m, function () {
      var course = DR.Stream.build(m, DR.config, { seed: App.state.seed });
      runCourse(m, course, [], function (bag) {
        App.state.bag = bag;
        App.state.privCaught = DR.Privacy.caught(m, bag); // 가릴 수 있는 개인정보 카드 — 나중에 빠졌으면 결과에 한 줄
        App.state.privStart = DR.Privacy.left(m, bag); // 첫 달리기 뒤 가방의 개인정보 카드 수(저장하지 않는 값) — 빼서 줄였는지 감독관이 안다(askSupervisor)
        App.afterRun(m);
      }, 0, null, { text: BACK_BRIEFING, go: function () { missionBriefing(m); } });
    }, recordLineFor(m));
  }

  // 이어하기: 저장된 체크포인트 화면으로 바로(P4)
  function resume(save) {
    var m = DR.Missions[save.mission];
    if (!m) { go('title'); return; }
    // 옛 저장(1 임무 침수 도중 · 4 임무 숫자판 도중): 지금 임무에 없는 카드·이름표가 가방에 있으면 그 임무 브리핑으로 돌려보낸다
    // (임무 기록 records는 그대로, 결판·동기·개인정보 진행도 처음부터 — DR.Save.fitsMission)
    if (save.mission !== 'tutorial' && !DR.Save.fitsMission(m, save.bag)) {
      save = Object.assign({}, save, { screen: 'briefing', bag: [], supplements: 0, firstTry: null, needRevealed: false, newIds: [], firstFails: [], named: [], seed: undefined,
        lost: 0, peer: 'none', peerPending: false, showdownPassed: false, privCaught: [], firstGrade: null });
    }
    App.state = { mission: save.mission, bag: save.bag, supplements: save.supplements, firstTry: save.firstTry,
      seed: save.seed === undefined ? seedFor(m) : save.seed, record: null, needRevealed: save.needRevealed, newIds: save.newIds, firstFails: save.firstFails || [], named: save.named || [], lost: save.lost || 0,
      peer: save.peer || 'none', peerPending: !!save.peerPending, showdownPassed: !!save.showdownPassed, privCaught: save.privCaught || [], firstGrade: save.firstGrade || null,
      passed: Array.isArray(save.passed) ? save.passed : undefined }; // 없으면 키 없음 그대로(저장 모양 유지) — 결과 때 passedOf가 기록으로 짐작
    if (save.screen === 'briefing') { if (save.mission === 'tutorial') tutorialBriefing(); else missionBriefing(m); }
    else if (save.screen === 'inspect') review(m);
    else if (save.screen === 'result') judgeAndShow(m);
    else prepSupplement(m, DR.Judge.judge(m, App.state.bag, DR.config, { named: App.state.named }));
  }

  // 바로 앞 제출에서 통과한 장면 id(저장 선택 필드 passed — 플레이테스트 2026-11-24 P0-2: 다시 낸 결과에서 이미 통과했던 장면의 학생 대사를 되풀이하지 않게).
  //   없는 옛 저장: 보충을 한 번이라도 했으면 첫 제출에서 놓치지 않은 장면(firstFails 밖), 아니면 아직 제출 전이라 없음
  function passedOf(m, save) {
    if (Array.isArray(save.passed)) return save.passed.slice();
    if (!save.supplements || save.firstTry === null || save.firstTry === undefined) return [];
    var missed = (save.firstFails || []).map(function (f) { return f.scene; });
    return m.scenes.map(function (s) { return s.id; }).filter(function (id) { return missed.indexOf(id) < 0; });
  }

  // 달리기 뒤: 검수 → 감독관 → 결과
  function afterRun(m) { review(m); }

  // look = 테두리를 잠깐 밝힐 이름표들(개인정보 카드가 남은 종류 — askSupervisor), 없으면 보통 검수
  function review(m, look) {
    checkpoint('inspect');
    DR.UI.inspect(m, App.state.bag, function () { askSupervisor(m); }, { newIds: App.state.newIds, lost: App.state.lost, run: App.state.run || null, look: look || null });
  }

  function askSupervisor(m) {
    // 목적 밖 개인정보 카드를 처리하지 않았으면 감독관이 막는다(설계 2026-11-08 ①) — 장면 판정과는 따로
    var pc = DR.Privacy.check(m, App.state.bag), T = {};
    ['blockMustRemove', 'blockMustRemove2', 'blockUnhandled', 'blockUnhandled2', 'blockMore', 'blockMoreRemoved', 'blockLook', 'blockLookCard'].forEach(function (k) { T[k] = DR.Privacy.text(m, k); }); // 임무별 문구(4 임무 = 답안지·학생 이름)
    if (!pc.ok) {
      // 일부만 가리고 다시 냈으면 같은 말을 되풀이하지 않고 남은 장 수와 **어느 종류인지**(남은 카드에 붙은 이름표 — '스마트폰')를 말한다. 어느 카드인지는 여전히 말하지 않는다.
      //   종류를 듣고도 그대로 다시 냈으면(App.state.privTold — 저장하지 않는 값) 검수로 돌아갈 때 그 종류 카드의 테두리를 잠깐 밝힌다(플레이테스트 2026-11-12)
      //   빼서 줄인 경우도 같다(2026-11-14): 가린 카드는 없어도 지난번 막혔을 때보다 남은 장 수가 줄었으면(App.state.privOpenLast — 저장하지 않는 값) '아직 n장 더'
      //   남은 수 = 아직 손봐야 할 개인정보 카드(가려서 끝난 것만 뺌 — 가려도 안 되는 카드를 가린 것은 남은 것). 기준 = 지난번 막혔을 때의 수, 처음 막힌 것이면 첫 달리기 뒤의 수
      var left = DR.Privacy.left(m, App.state.bag) - pc.handled, base = App.state.privOpenLast || App.state.privStart || 0;
      var removedSome = pc.reason !== 'mustRemove' && !pc.handled && base > 0 && left < base;
      var typed = pc.reason !== 'mustRemove' && (pc.handled > 0 || removedSome), kinds = [], look = null;
      App.state.privOpenLast = left;
      if (typed) {
        DR.Privacy.openCards(m, App.state.bag).forEach(function (c) { var l = DR.Cards.currentLabel(m, c); if (l && kinds.indexOf(l) < 0) kinds.push(l); });
        var kindText = kinds.map(function (l) { return DR.Cards.labelText(m, l); }).join('·');
        if (App.state.privTold) look = kinds;
        App.state.privTold = true;
      }
      // 첫 줄의 {n} = 아직 손보지 않은 장 수(임무 문구에 {n}이 있을 때만 — 1 임무 "가리지 않은 개인정보 사진이 n장 있어", 플레이테스트 2026-11-24 P1-3)
      var first = (typed ? (pc.handled > 0 ? T.blockMore : T.blockMoreRemoved).replace('{kind}', kindText) : T.blockUnhandled).replace('{n}', pc.open);
      // 같은 이유로 두 번째(이후) 보류되면 그 카드 자체에 테두리(임무 privacy.lookCards — 1 임무). 첫 보류에는 스스로 찾게 둔다. 저장하지 않는 값(privBlock)
      var again = App.state.privBlock && App.state.privBlock.reason === pc.reason ? App.state.privBlock.n + 1 : 1;
      App.state.privBlock = { reason: pc.reason, n: again };
      var cardsLook = m.privacy && m.privacy.lookCards && again >= 2 ? DR.Privacy.openCards(m, App.state.bag).map(function (c) { return c.id; }) : null;
      if (cardsLook && cardsLook.length) look = { ids: cardsLook };
      var second = cardsLook && cardsLook.length ? T.blockLookCard : look ? T.blockLook.replace('{kind}', kindText) : T.blockUnhandled2;
      var lines = pc.reason === 'mustRemove' ? [T.blockMustRemove, T.blockMustRemove2] : [first, second];
      DR.UI.supervisorBlock(lines.map(function (t, i) { return { who: 'supervisor', text: t, face: i ? 'explain' : 'worried' }; }), function () { review(m, look); });
      return;
    }
    App.state.privTold = false; App.state.privOpenLast = 0; App.state.privBlock = null;
    DR.UI.supervisor(m.story.supervisorQuestion, function () { review(m); }, function () { judgeAndShow(m); }, m.supervisorRecap ? { mission: m, bag: App.state.bag } : null);
  }

  // named = 앞선 결과에서 오염 원인으로 이름이 나온 것 — 아직 가방에 남아 있으면 그 장면은 통과하지 않는다(DR.Judge)
  function judgeAndShow(m) {
    // 결과 화면은 '바로 앞 제출에서 통과한 장면'을 알아야 한다(그 장면은 학생 대사 대신 '지난번 제출 때 이미 떴다'). 이번 결과를 다 본 뒤에 이번 통과로 바꾼다
    //   — 'result'에서 이어 하면 같은 판정·같은 대사가 다시 나오게(체크포인트는 바꾸기 전 값). 첫 제출(보충 0번)은 없음
    var passedBefore = passedOf(m, App.state);
    var r = DR.Judge.judge(m, App.state.bag, DR.config, { named: App.state.named || [] });
    App.lastJudge = r;
    if (App.state.firstTry === null) {
      App.state.firstTry = r.allPass;
      // 첫 판에 놓친 장면(3 임무 정체 공개가 '누구나 하는 실수'의 예로 읽는다)
      App.state.firstFails = r.scenes.filter(function (s) { return !s.pass; }).map(function (s) {
        // missing = 그 장면에서 빠진 조합(선택 필드 — 챕터 끝 개념 질문이 첫 실패 조합으로 문장을 만든다, DR.ResultLine.conceptFor). 옛 기록엔 없음
        return { scene: s.id, title: m.scenes.filter(function (x) { return x.id === s.id; })[0].title, kind: s.failKind, missing: (s.missing || []).slice() };
      });
      // 4 임무: 첫 판정의 채점 시연 결과 + 첫 가방 — 임무 완료 화면에서 같은 답안지로 전후를 견준다(교사 피드백 2026-11-09, 저장 선택 필드)
      if (m.grading) App.state.firstGrade = DR.GradeCompare.snapshot(m, r, App.state.bag);
    }
    App.state.needRevealed = true; // 첫 결과부터 필요 장수 공개(P3)
    checkpoint('result');
    // 이 결과에서 이름이 나온 오염 원인을 기억(저장은 다음 체크포인트에서 — 'result'에서 이어 하면 같은 판정이 다시 나오게)
    App.state.named = App.state.named || [];
    r.scenes.forEach(function (s) { (s.contaminated || []).forEach(function (src) { if (App.state.named.indexOf(src) < 0) App.state.named.push(src); }); });
    function showResult() {
      DR.UI.result(m, r, function () {
        App.state.passed = r.scenes.filter(function (s) { return s.pass; }).map(function (s) { return s.id; });
        // 4 임무: 장면 결과 바로 뒤 결판(선배의 옛 답안) — 한 번 읽으면 다시 하지 않는다
        if (m.showdownScene && !App.state.showdownPassed) showdown(m, r);
        else afterResult(m, r);
      }, { passedBefore: passedBefore });
    }
    // 2 임무: 장면별 결과 전에 컨베이어 실제 분류(spec §5.5). 1 임무 결과는 그대로
    if (m.conveyor) DR.UI.conveyor(m, r, showResult);
    else if (m.guide) DR.UI.guide(m, r, showResult); // 3 임무: 길 안내 시연
    else if (m.grading) DR.UI.grade(m, r, showResult); // 4 임무: 채점 시연
    else showResult();
  }

  function afterResult(m, r) {
    if (r.allPass || App.state.supplements >= DR.config.maxSupplements) finishMission(m);
    else prepSupplement(m, r);
  }

  // 4 임무 결판(설계 §5.6): 선배 답안 한 장을 우리 AI가 읽나(DR.Judge.readable — 결판 장면의 조합만).
  //   읽음 → 결판 끝(다른 장면이 남았고 보충이 남으면 감독관 한 줄 뒤 보통 보충, 아니면 재연결)
  //   못 읽음 → "또 지웠잖아" → 동기 합류(처음 한 번 peerJoin) → 동기 카드(DR.Showdown: 남은 보충 2 = 뺄 수 있음 / 1 = 고정 / 0 = 고정 + 다시 제출)
  function sheetLine(m, l, read, bg) {
    return Object.assign({ bg: bg, sheet: { mission: m.id, read: read } }, l);
  }
  function showdown(m, r) {
    var sd = m.story.showdown, ok = DR.Judge.readable(m, r);
    // 못 읽은 까닭: 크게 기운 1을 못 배움 → "7 · ✕"(위험) / 표 안 답만 못 배움 → "답 없음 · 사람 채점"(불편) — 장면 결과와 같은 말
    var s4 = r.scenes.filter(function (s) { return s.id === m.showdownScene; })[0];
    var sc = m.scenes.filter(function (s) { return s.id === m.showdownScene; })[0];
    var dangerMissing = sc.combos.some(function (c) { return s4.missing.indexOf(c.id) >= 0 && c.danger; });
    var read = ok ? true : (dangerMissing ? false : 'hold');
    // 못 읽음: 선배 글씨 같은 카드를 뺀 적이 있으면 "또 지웠잖아", 모자라기만 했으면 failKept "또 못 읽잖아"(플레이테스트 2026-11-18 P0-4)
    var failLines = DR.Showdown.erasedMine(m, App.state.erased) || !sd.failKept ? sd.fail : sd.failKept;
    var lines = sd.ask.map(function (l) { return sheetLine(m, l, null, sd.bg); })
      .concat([sheetLine(m, ok ? sd.readPass : read === 'hold' ? sd.readHold : sd.readFail, read, sd.bg)])
      .concat((ok ? sd.pass : failLines).map(function (l) { return sheetLine(m, l, read, sd.bg); }));
    var mode = null;
    if (ok) {
      if (!r.allPass && App.state.supplements < DR.config.maxSupplements) lines.push(Object.assign({ bg: sd.bg }, sd.passOthers));
    } else {
      mode = DR.Showdown.peerMode(App.state, DR.config);
      // 동기 카드로 다 채워져 보충 달리기 없이 다시 제출로 가면 마지막 줄을 peerJoinNoRun으로(P0-3 — 보충 준비 화면과 말이 맞게)
      var noRun = sd.peerJoinNoRun && DR.Showdown.peerNoRun(m, App.state, DR.config, DR.Judge.shortfall);
      if (App.state.peer === 'none') sd.peerJoin.forEach(function (l, i) { lines.push(Object.assign({ bg: sd.bg }, noRun && i === sd.peerJoin.length - 1 ? sd.peerJoinNoRun : l)); });
      if (mode !== 'removable') lines.push(Object.assign({ bg: sd.bg }, sd.peerFixed));
    }
    DR.UI.dialogue(lines, function () {
      if (ok) { App.state.showdownPassed = true; afterResult(m, r); return; }
      App.state.peer = mode === 'removable' ? 'joined' : 'fixed';
      // 보충 달리기가 끝나면 동기 카드가 가방에 들어온다. 남은 보충 0번(mode 'resubmit')이면 보충 준비가 달리기 없이 다시 제출로만 —
      // 가방 칸이 모자라면 거기서 비우게 한다(30칸을 넘지 않게, 리뷰 I3). 보충 횟수 밖
      App.state.peerPending = true;
      prepSupplement(m, r);
    });
  }

  // 보충: 빠진 조합에 모자란 장 수만큼(여유 포함) 그 카드가 나오는 짧은 코스. 이미 모은 가방은 그대로.
  // 부족분은 보충 준비에서 플레이어가 카드를 뺀 뒤의 가방으로 센다.
  // 4 임무 동기 카드(peerPending): 달리기 뒤 가방에 NEW로 붙는다 — 부족분 계산엔 미리 넣고, 달리기 가방 칸은 그만큼 비워 둔다
  function prepSupplement(m, r) {
    App.state.newIds = [];
    App.state.run = null;
    App.state.lost = 0; // 달리지 않고 다시 제출하는 길에서 지난 달리기 숫자가 다시 뜨지 않게
    checkpoint('prep');
    var extra = App.state.peerPending ? DR.Showdown.peerCards(m, App.state.bag, App.state.peer === 'fixed') : [];
    // 결판에서 못 읽었는데 보충이 남지 않음(설계 §5.6 '0번') → 달리기 없이 동기 카드를 고정으로 넣고 다시 제출 1회, 보충 횟수 밖
    var outside = App.state.peerPending && App.state.supplements >= DR.config.maxSupplements;
    DR.UI.supplementPrep(m, r, App.state.bag, function (bag, opts) {
      // 3D를 못 열어 보충 준비로 돌아갈 때 되돌릴 값(달리지 못한 보충은 세지 않고, 동기 카드 차례도 그대로)
      var undo = { supplements: App.state.supplements, peerPending: App.state.peerPending };
      if (!outside) App.state.supplements++;
      App.state.peerPending = false;
      var extraIds = extra.map(function (c) { return c.id; });
      // 모자란 조합이 없으면(가짜만 뺀 경우) 달리지 않고 다시 제출 — 보충 1회로 센다. 동기 카드가 들어오면 검수에서 먼저 보여 준다
      if (opts && opts.resubmit) {
        App.state.bag = bag.concat(extra);
        if (extra.length) { App.state.newIds = extraIds; review(m); } else askSupervisor(m);
        return;
      }
      var short = DR.Judge.shortfall(m, bag.concat(extra), DR.config);
      var course = DR.Stream.build(m, DR.config, { seed: App.state.seed + App.state.supplements, focusCounts: short });
      // 달리기 화면의 누적 목표: 출발할 때 모자란 조합 먼저, 가방 + 동기 카드 + 이번에 잡은 카드를 붙은 이름표 기준으로(교사 피드백 2026-11-09)
      var needPlan = DR.NeedGoal.plan(m, bag, extra, DR.config, App.state.named || []);
      runCourse(m, course, bag, function (fresh) {
        // 보충 코스의 카드 번호는 0부터 다시 시작한다 → 첫 판 카드와 겹치지 않게 접두사(NEW 표시·되돌리기가 엉뚱한 카드를 가리키지 않게)
        fresh.forEach(function (c) { c.id = 's' + App.state.supplements + '_' + c.id; });
        App.state.bag = bag.concat(fresh).concat(extra);
        // 보충 뒤에도 첫 판처럼 검수를 거친다. 새로 담은 카드에는 NEW(P3)
        App.state.newIds = fresh.map(function (c) { return c.id; }).concat(extraIds);
        review(m);
      }, extra.length, needPlan, { text: '보충 준비로 돌아가기', go: function () {
        App.state.supplements = undo.supplements; App.state.peerPending = undo.peerPending;
        prepSupplement(m, r);
      } });
    }, { extra: extra, peerFixed: App.state.peer === 'fixed', forceResubmit: outside });
  }

  // 3 임무 정체 공개: 1·2 임무 첫 판 실수 기록이 있으면 그 장면 이름을 '누구나 하는 실수'의 예로, 없으면 일반 문장
  function revealLines(m) {
    var rv = m.story.reveal;
    if (!rv) return [];
    var hit = null;
    ['m1', 'm2'].forEach(function (id) {
      var rec = App.records[id];
      // 옛 침수 임무 기록의 장면 이름은 인용하지 않는다(지금 임무에 있는 장면만)
      var fails = rec && rec.firstFails ? rec.firstFails.filter(function (f) { return DR.Missions[id].scenes.some(function (s) { return s.title === f.title; }); }) : [];
      if (!hit && fails.length) hit = { mission: DR.Save.missionName(id), scene: fails[0].title };
    });
    var mid = hit ? { who: rv.withRecord.who, text: rv.withRecord.text.replace('{mission}', hit.mission).replace('{scene}', hit.scene), face: rv.withRecord.face } : rv.withoutRecord;
    var out = rv.before.concat([mid]).concat(rv.after);
    // 장면 그림(rv.bg)이 있으면 정체 공개 줄마다 붙인다 — 대화창(DR.UI.dialogue)이 줄의 bg를 뒤에 깐다
    return rv.bg ? out.map(function (l) { return Object.assign({ bg: rv.bg }, l); }) : out;
  }

  // 임무 끝: 기록을 한 곳(DR.App.records + 저장소 records)에 남긴다 — 다음 임무 브리핑 한 줄, 3 임무 정체 공개, (검토 중인) 도시 복구 화면이 읽는다
  function finishMission(m) {
    App.state.record = { firstTry: App.state.firstTry, supplements: App.state.supplements };
    var fixed = (App.state.bag || []).filter(function (c) { return c.label !== undefined && !c.ambiguousId; }).length;
    var rec = { cleared: true, passed: !!(App.lastJudge && App.lastJudge.allPass), firstTry: App.state.firstTry === true,
      supplements: App.state.supplements, firstFails: App.state.firstFails || [], fixedLabels: fixed };
    var cityBefore = cityCount();
    // 개인정보 가리기 결과(임무 완료 요약 한 줄 — 플레이테스트 2026-11-18 P1-10). 저장하지 않는 값: 이 탭에서 끝낸 직후에만 보인다
    //   (뒤 활동을 새로고침 뒤 이어 하면 줄이 없다 — 저장 형식을 바꾸지 않으려고). 담은 장 수 = 첫 달리기 뒤 셈(privStart)과 남은 카드·뺀 가리기 카드 중 큰 쪽
    var st = App.state, gotAtStart = Math.max(st.privStart || 0, DR.Privacy.left(m, st.bag) + DR.Privacy.wasted(m, st.privCaught, st.bag));
    //   새로고침 뒤 결과 화면에서 이어 끝냈으면 첫 달리기 뒤 셈이 없다 — 빼기만 되는 카드(2 임무 얼굴)는 셀 길이 없어, 셈이 0이면 줄을 내지 않는다(없다고 잘못 말하지 않게)
    App.privacyDone = { mission: m.id, t: DR.Privacy.tally(m, st.bag, gotAtStart), known: st.privStart !== undefined };
    // 챕터 끝 답(설계 2026-11-08 ②)은 다시 깨도 이어 간다 — 이전 답을 채운 채 보여 주고, 처음 선택은 처음 값 그대로
    if (m.chapterEnd) rec.chapter = DR.Save.chapterOf(App.records, m.id);
    App.records[m.id] = rec;
    // 여기까지 = 게임 결과 완료(기록·도시 칸). 뒤 활동(마지막 대화 → 챕터 끝 → 도시 복구 → 임무 완료 화면)은 따로 저장해
    //   도중에 나가도 그 자리로 돌아온다(리뷰 2026-11-10 ③ — 전엔 다음 접속에서 '다음 임무부터'만 나와 챕터 끝으로 못 돌아갔다)
    var e = { mission: m.id, step: 0, city: DR.Save.cityStep(m.id, cityBefore, cityCount()), peer: App.state.peer || 'none',
      // 4 임무: 같은 답안지 전후 비교 줄(답안 사진 · 처음 판정 · 내가 바꾼 자료 · 마지막 판정). 첫 판정 기록이 없는 옛 저장이면 없음
      compare: m.grading && App.lastJudge ? DR.GradeCompare.rows(m, App.state.firstGrade, App.lastJudge, App.state.bag || [], DR.config) : null };
    DR.Shell.saveNotice(DR.Save.completeMission(rec, e));
    runEnding(m, e);
  }

  // 임무 뒤 활동 — e = DR.Save.ending 꼴({ mission, step, city, peer, compare }). 끝낸 직후(step 0)에도, 이어하기(resumeEnding)에도 이 길 하나.
  //   기록(records)은 여기서 새로 쓰지 않는다 → 이어 해도 완료 기록·도시 칸이 두 번 세어지지 않는다(챕터 끝 답만 ui-chapter가 기록에 채움).
  //   1~3 임무: [step 0] 마지막 대화(선배·정체 공개) → [1~3] 챕터 끝 → [4] 도시 복구(아직 안 봤으면) → 마무리 대화 → 임무 완료 화면
  //   4 임무:   [step 0] 도시 재연결(아직 안 봤으면) → [1~3] 챕터 끝 → [4] 의뢰인·동기·해커의 이후 → 마무리 대화 → 임무 완료 화면(토론 질문·비교표)
  //   임무 완료 화면의 [타이틀로]·[다음 임무로]를 눌러야 뒤 활동 완료(DR.Save.endingDone) — 그 전에 나가면 '임무 마무리부터' 다시 본다
  function runEnding(m, e) {
    var rec = App.records[m.id] || {};
    function mark(patch) { Object.keys(patch).forEach(function (k) { e[k] = patch[k]; }); DR.Shell.saveNotice(DR.Save.setEnding(e)); }
    function leave(fn) { return function () { DR.Shell.saveNotice(DR.Save.endingDone()); fn(); }; }
    // 이번 판 요약: 첫 제출에서 놓친 장면 · 보충 달리기 횟수 · 고친 이름표 수(이름표를 고칠 수 있는 임무만) — 기록에서 읽는다
    var fails = rec.firstFails || [];
    var summary = [
      '첫 제출에서 놓친 장면: ' + (fails.length ? fails.map(function (f) { return f.title; }).join(', ') : '없음'),
      '보충 달리기: ' + (rec.supplements || 0) + '번'
    ];
    if (m.labels && m.relabel !== false) summary.push('고친 이름표: ' + (rec.fixedLabels || 0) + '장');
    var pdx = App.privacyDone && App.privacyDone.mission === m.id ? App.privacyDone : null;
    var pd = pdx && (pdx.known || pdx.t.got) ? DR.Privacy.summaryLine(m, pdx.t) : null;
    if (pd) summary.push(pd);
    var bestRun = DR.Save.runOf(m.id).best;
    if (bestRun !== null) summary.push('달리기 최고 기록: 딱 맞게 ' + bestRun + '%');
    // 마무리 배경: 끝내 통과하지 못하고 끝난 판(rec.passed === false)은 story.outroFailBg가 있으면 그 그림 — 1 임무의 '해결된 장면'이 실패한 판에 깔리지 않게.
    //   마지막 대화(선배)·마무리 대화·임무 완료 화면(어둡게)이 같은 그림을 쓴다(플레이테스트 2026-11-12 — 선배 대사가 어두운 바탕에 대화창만 떴다)
    var obg = rec.passed === false && m.story.outroFailBg ? m.story.outroFailBg : m.story.outroBg;
    var outroOpts = { kicker: m.title + ' 완료', bg: obg || null, next: m.next && DR.Missions[m.next] ? leave(function () { startMission(m.next); }) : null,
      // 같은 임무를 다른 코스로 다시(도입 대화는 건너뛰고 브리핑부터). 완료 기록은 다시 깨면 새 판으로 바뀐다(전부터 — 임무 고르기와 같음)
      replay: leave(function () { newMission(m); missionBriefing(m); }) };
    function toOutro() {
      outroOpts.summary = summary.concat(DR.UI.chapterSummary(m, DR.Save.chapterOf(App.records, m.id)));
      outroOpts.compare = DR.UI.gradeCompare(m, e.compare);
      DR.UI.outro(withBg(m.story.outro, obg), leave(function () { DR.Sfx.play('ui'); go('title'); }), outroOpts);
    }
    // 챕터 끝: 다른 용도 요청 → 개념 질문 → 짧은 생각(js/ui-chapter.js). 데이터가 없는 임무(옛 침수)·이미 마친 경우는 건너뜀
    function chapterPart(then) {
      if (e.step >= 4) { then(); return; }
      if (!m.chapterEnd) { mark({ step: 4 }); then(); return; }
      DR.UI.chapter(m, { step: Math.max(1, e.step), onStep: function (n) { mark({ step: n }); } }, function () { mark({ step: 4 }); then(); });
    }
    // 도시 복구: 아직 안 본 것만(보고 [계속]을 누르면 지운다 — 이어 해도 다시 뜨지 않음)
    function cityPart(then) {
      if (!e.city) { then(); return; }
      cityScreen(m, e.city, function () { mark({ city: null }); then(); });
    }
    if (m.story.after) {
      // 4 임무: 도시 재연결(늘 5/5) → 챕터 끝 → 의뢰인 한 줄 → (동기가 합류한 적 없으면) 동기의 상자 → 해커의 이후(bg) → 마무리(최종 토론 질문)
      var af = m.story.after;
      var lines = (rec.passed ? m.story.reconnect.pass : m.story.reconnect.partial).slice();
      if (e.peer === 'none') lines.push(m.story.showdown.peerBox);
      // 의뢰인·동기 줄에도 같은 장면 그림(af.bg)을 깐다 — 전엔 이 줄들만 어두운 바탕이다가 '해커의 이후'에서 그림이 떴다
      lines = withBg(lines.concat(af.lines), af.bg);
      outroOpts.headline = '도시가 다시 이어졌다';
      outroOpts.questions = m.story.questions;
      // 챕터 끝 = 재연결 5/5 뒤·의뢰인 대사 전
      cityPart(function () { chapterPart(function () { DR.UI.dialogue(lines, toOutro); }); });
      return;
    }
    // 1~3 임무: 마지막 대화(선배·정체 공개) → 챕터 끝 → 도시 복구(칸이 늘었을 때만) → 임무 완료
    function lastTalk(then) { if (e.step === 0) DR.UI.dialogue(revealLines(m).concat(withBg(m.story.senior, obg)), then); else then(); }
    lastTalk(function () { chapterPart(function () { cityPart(toOutro); }); });
  }

  // 타이틀 '이어하기'(뒤 활동 도중에 나갔을 때): 기록이 남은 임무만. 깨진 값이면 지우고 타이틀로
  function resumeEnding(e) {
    var m = e && DR.Missions[e.mission];
    if (!m || !(App.records[m.id] && App.records[m.id].cleared)) { DR.Shell.saveNotice(DR.Save.endingDone()); go('title'); return; }
    App.state = { mission: m.id, bag: [], supplements: 0, firstTry: null, firstFails: [], named: [], seed: seedFor(m), record: null, needRevealed: true, newIds: [],
      peer: e.peer, peerPending: false, showdownPassed: false, privCaught: [] };
    runEnding(m, e);
  }

  // 테스트 훅: 달리는 중 현재 코스에서 key(또는 ambiguousId) 카드를 앞에서부터 골라 가방에 넣는다
  // 개인정보 카드(privateId)는 건너뛴다 — 부르려면 그 privateId를 id로 준다
  function debugFill(counts) {
    var items = DR.Run.course().items;
    Object.keys(counts).forEach(function (id) {
      var need = counts[id];
      for (var i = 0; i < items.length && need > 0; i++) {
        var it = items[i];
        if (it.kind === 'card' && (it.privateId ? it.privateId === id : (it.key === id || it.ambiguousId === id || it.fakeId === id)) && !DR.Run.isTaken(it.uid)) {
          DR.Run.debugTake(it.uid); need--;
        }
      }
      if (need > 0) throw new Error('코스에 ' + id + ' 카드가 모자람');
    });
  }

  // 디버그 진입: index.html?run=m1 — 타이틀을 건너뛰고 그 임무 달리기만(손맛 조정·테스트용)
  function debugRun(id) {
    var m = DR.Missions[id];
    go('run');
    var course = DR.Stream.build(m, DR.config, { seed: m.seed });
    App.course = course;
    var started = DR.Run.start(document.getElementById('run-stage'), {
      mission: m, course: course, bag: [], bagMax: m.bag,
      onEnd: function (r) { root.__runResult = r; }
    });
    if (started === false) { App.course = null; DR.UI.no3d(function () { go('title'); }, '처음 화면으로'); }
  }

  // 검수·보충 준비에서 카드를 뺐다/되돌렸다(js/ui-inspect.js removeWithUndo) — 이번 임무에서 뺀 종류(App.state.erased, 저장하지 않는 값).
  //   4 임무 결판의 선배 대사가 읽는다(P0-4). 새로고침 뒤에는 비어 있다 = "또 못 읽잖아" 쪽
  function noteRemoved(card, undo) {
    if (!App.state || !card || !card.key) return;
    var e = App.state.erased = App.state.erased || [];
    if (!undo) e.push(card.key);
    else { var at = e.indexOf(card.key); if (at >= 0) e.splice(at, 1); }
  }

  var App = {
    screen: 'title', state: null, lastJudge: null, course: null, records: DR.Save.records(), noteRemoved: noteRemoved,
    go: go, cityCount: cityCount, startTutorial: startTutorial, practiceTutorial: practiceTutorial, startMission: startMission, afterRun: afterRun, debugFill: debugFill, resume: resume, resumeEnding: resumeEnding,
    mission: function () { return App.state ? DR.Missions[App.state.mission] : null; }
  };
  DR.App = App;
  // 다른 탭에서 '처음부터'를 눌렀다(보안 검토 2026-11-18 #1, js/save.js 맨 위) — 이 탭이 메모리에 든 옛 기록·챕터 끝 답안을
  //   다시 저장하지 않게 비우고, 새로고침해 새 저장(처음 화면)에서 다시 시작한다. 그 사이의 늦은 쓰기는 save.js가 버린다
  DR.Save.onStale(function () {
    App.records = {};
    if (root.location && typeof root.location.reload === 'function') root.location.reload();
  });

  var params = new URLSearchParams(root.location.search);
  if (params.get('run')) debugRun(params.get('run'));
  else if (params.get('start')) startMission(params.get('start'));
  else DR.Shell.renderTitle();
  // 첫 타이틀은 go()를 거치지 않는다 — 카드 사진 미리 받기(약 0.7MB)는 시작 화면 그림·초상을 다 받은 뒤에(2026-11-10 — 전엔 0.3초 뒤라 느린 회선에서 시작 화면 그림과 회선을 나눠 썼다)
  //   그 전에 임무로 들어가면 go('briefing'|'run')이 바로 받는다
  function preloadSoon() { setTimeout(function () { if (DR.CardArt.preloadPhotos) DR.CardArt.preloadPhotos(); }, 300); }
  if (document.readyState === 'complete') preloadSoon(); else root.addEventListener('load', preloadSoon);
})(window);
