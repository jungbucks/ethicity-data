/*
 * 일시정지·타이틀(P4).
 * 일시정지: HUD 버튼 · Esc · P, 탭이 숨겨지거나 창이 포커스를 잃으면 자동으로. 메뉴 = 계속하기 / 도움말 / 처음으로(확인 한 번).
 *          달리기 멈춤은 DR.Run.setPaused 하나로(run3d의 S.hidden은 그림만 쉬고, 다시 보여도 메뉴가 열려 있으면 멈춘 채).
 * 타이틀: 저장이 있으면 "이어하기"(기본)와 "처음부터"(확인), 튜토리얼을 끝낸 적이 있으면 "튜토리얼 건너뛰기"를 고를 수 있다.
 *   진행 중인 임무가 없고 기록이 있으면 "N 임무부터 이어하기"(기록에서 안 깬 첫 임무, 그 카드에 '다음은 여기'), 다 깼으면 "처음부터 다시"(플레이테스트 4).
 */
(function (root) {
  'use strict';

  var DR = root.DR;
  function el() { return DR.UI.el.apply(null, arguments); }

  /* ---------- 일시정지 ---------- */
  var menu = null;
  // 결승 연출 중에는 일시정지가 없다(버튼·Esc·P·자동 일시정지 모두 여기서 막힌다)
  function running() { var p = DR.Run.peek(); return DR.App.screen === 'run' && p.running && !p.finishing; }
  function resume() { DR.Run.setPaused(false); }

  function openPause() {
    if (menu || !running() || document.querySelector('dialog[open]')) return;
    DR.Run.setPaused(true);
    var leaving = false;
    menu = DR.UI.modal({
      title: '일시정지',
      body: [el('p', { class: 'note', text: '달리기를 잠깐 멈췄어요. Esc나 P를 누르면 이어서 달려요.' }), bgmToggle()],
      actions: [
        { text: '계속하기', primary: true },
        { text: '도움말', onClick: function () { leaving = true; menu.close(); DR.UI.help(DR.App.mission(), { onClose: reopen }); } },
        { text: '처음으로', onClick: function () { leaving = true; menu.close(); confirmQuit(); } }
      ],
      onClose: function () { menu = null; if (!leaving) resume(); }
    });
  }
  // 배경음악 켬/끔(효과음 ♪ 버튼과 따로, ethicity.data.bgm에 남음) — 달리는 동안만 음악이 나오므로 달리기 일시정지 메뉴에 둔다
  function bgmToggle() {
    if (!DR.Bgm) return null;
    var box = el('input', { type: 'checkbox', id: 'opt-bgm' });
    box.checked = DR.Bgm.isOn();
    box.addEventListener('change', function () { DR.Bgm.set(box.checked); });
    return el('label', { class: 'opt-toggle', for: 'opt-bgm' }, [box, el('span', { text: '배경음악' })]);
  }
  // 도움말·확인을 닫으면 일시정지 메뉴로 돌아온다(달리기는 계속 멈춘 채)
  function reopen() { if (running()) { DR.Run.setPaused(false); openPause(); } }

  function confirmQuit() {
    var chose = false;
    DR.UI.modal({
      title: '처음으로 갈까요?',
      body: [el('p', { text: '이번 달리기에서 잡은 카드는 저장되지 않아요. 마지막 저장 지점부터 이어 할 수 있어요.' })],
      actions: [
        { text: '처음으로', primary: true, onClick: function () { chose = true; DR.Run.stop(); DR.App.go('title'); } },
        { text: '취소' }
      ],
      onClose: function () { if (!chose) reopen(); }
    });
  }

  root.addEventListener('keydown', function (e) {
    if (DR.App.screen !== 'run') return;
    var p = e.code === 'KeyP' || e.key === 'p' || e.key === 'P';
    if (menu) { if (p) { e.preventDefault(); menu.close(); } return; } // Esc는 다이얼로그가 스스로 닫는다
    if (document.querySelector('dialog[open]')) return; // 도움말·확인 창이 떠 있으면 그 창의 Esc를 막지 않는다
    if (e.key === 'Escape' || p) { e.preventDefault(); openPause(); }
  }, true);
  // 자동 일시정지(탭 숨김·창 포커스 잃음). 자동 테스트는 여러 페이지를 오가며 달리기를 직접 조종하므로 끌 수 있게(__DR_NO_AUTOPAUSE)
  function autoPause() { if (!root.__DR_NO_AUTOPAUSE) openPause(); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) autoPause(); });
  // 저장되지 못한 '처음부터'가 있으면 탭을 떠나기 전에 한 번 더 써 본다(js/save.js flush — 밀린 것이 없으면 아무 일도 안 함)
  function saveNotice(ok) {
    var banner = document.getElementById('save-notice');
    if (!banner) return;
    banner.hidden = ok;
    document.getElementById('save-retry').hidden = DR.Save.status() === 'off';
  }
  function flushSave() {
    var status = DR.Save.status();
    if (status === 'unsaved' || status === 'stale') saveNotice(DR.Save.flush());
  }
  document.getElementById('save-retry').addEventListener('click', flushSave);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushSave(); });
  root.addEventListener('pagehide', flushSave);
  root.addEventListener('blur', autoPause);
  var pauseBtn = document.getElementById('btn-pause');
  if (pauseBtn) pauseBtn.addEventListener('click', function () { DR.Sfx.play('ui'); openPause(); });

  /* ---------- 타이틀 ---------- */
  // 시작 화면을 떠날 때의 짧은 전환(끊긴 선이 이어지며 주인공이 달려 나감) — 기능은 그대로, 0.55초 뒤 실행
  function leave(fn) { if (DR.TitleScene) DR.TitleScene.leave(fn); else fn(); }
  // '처음부터'가 저장되지 않았을 때의 안내 — stale = 옛 기록이 이 기기에 남음, unsaved = 옛 기록은 지웠지만 저장이 안 됨
  var RESET_FAIL = {
    stale: { title: '예전 기록을 지우지 못했어요', text: '이 탭에서는 처음부터 새로 해요. 하지만 이 기기에는 예전 기록이 남아 있어서, 저장이 다시 되기 전에 새로고침하면 예전 기록이 다시 보여요.' },
    unsaved: { title: '지금은 저장이 안 돼요', text: '예전 기록은 지웠어요. 하지만 새 진행이 저장되지 않아서, 이 탭을 닫으면 처음으로 돌아가요.' }
  };
  function resetFailNotice(why, go) {
    var went = false;
    function once() { if (!went) { went = true; go(); } }
    DR.UI.modal({
      title: RESET_FAIL[why].title,
      body: [el('p', { id: 'reset-fail', 'data-why': why, text: RESET_FAIL[why].text })],
      actions: [{ id: 'btn-reset-fail-go', text: '새로 시작', primary: true, onClick: once }],
      onClose: once // Esc·바깥 누르기로 닫아도 이미 고른 '처음부터'는 그대로 간다
    });
  }
  function startChoice(clearFirst) {
    // 처음부터: 저장과 함께 메모리의 임무 기록도 비운다(3 임무 정체 공개가 지운 기록을 인용하지 않게)
    //   초기화가 저장소에 닿지 못했으면(DR.Save.status — 리뷰 2026-11-12) 사실대로 알린 뒤 시작한다. 그동안 이 탭은 메모리의 저장본으로 진행(js/save.js 맨 위)
    function begin(fn) {
      return function () {
        DR.Sfx.unlock();
        if (!clearFirst) { leave(fn); return; }
        var certificateReset = DR.Save.clear(); saveNotice(certificateReset); DR.App.records = {};
        if (root.GameCertificate) { if (certificateReset) root.GameCertificate.begin(); else root.GameCertificate.block(); }
        var why = DR.Save.status();
        if (!RESET_FAIL[why]) { leave(fn); return; }
        setTimeout(function () { resetFailNotice(why, function () { leave(fn); }); }, 0); // 확인 창이 닫힌 다음에 연다
      };
    }
    var s = DR.Save.load();
    var acts = s && s.tutorialDone
      ? [{ text: '튜토리얼부터', primary: true, onClick: begin(DR.App.startTutorial) },
         { text: '튜토리얼 건너뛰기', onClick: begin(function () { DR.App.startMission('m1'); }) },
         { text: '취소' }]
      : [{ text: '처음부터', primary: true, onClick: begin(DR.App.startTutorial) }, { text: '취소' }];
    DR.UI.modal({
      title: clearFirst ? '처음부터 할까요?' : '어디서 시작할까요?',
      body: clearFirst ? [el('p', { text: '저장된 진행은 지워져요.' })] : [],
      actions: acts
    });
  }

  // 달릴 주인공(공통 팩 온유·다온) — 고르면 바로 저장, 다음 달리기부터 그 3D 모델
  function renderHeroPick() {
    var box = document.getElementById('hero-pick');
    if (!box || !DR.HeroModel) return;
    box.innerHTML = '';
    box.appendChild(el('span', { class: 'hero-pick-label', text: '달릴 주인공' }));
    var cur = DR.Save.hero();
    DR.HeroModel.ids.forEach(function (id) {
      var b = el('button', { class: 'hero-chip hero-' + id, type: 'button', 'aria-label': DR.HeroModel.names[id] }, [
        DR.UI.characterPortrait(id, 88), el('span', { text: DR.HeroModel.names[id] })
      ]);
      b.dataset.hero = id;
      b.setAttribute('aria-pressed', String(id === cur));
      b.addEventListener('click', function () {
        DR.Sfx.play('ui'); DR.Save.setHero(id);
        box.querySelectorAll('[data-hero]').forEach(function (chip) {
          chip.setAttribute('aria-pressed', String(chip === b));
        });
        if (DR.TitleScene) DR.TitleScene.setHero(id);
        // 고른 카드는 잠깐 다른 표정(초상 2번째 칸)
        var img = box.querySelector('[data-hero="' + id + '"] .character-portrait img');
        if (img) { img.style.transform = 'translateX(-25%)'; setTimeout(function () { img.style.transform = 'translateX(-0%)'; }, 900); }
      });
      box.appendChild(b);
    });
  }

  // AI 봇: 달릴 주인공 묶음 밖의 안내 역할(고를 수 없음). 초상 칸·말풍선은 DR.TitleScene이 바꾼다
  function renderGuide() {
    var box = document.getElementById('title-guide');
    if (!box) return;
    box.innerHTML = '';
    box.appendChild(el('div', { class: 'tl-bot' }, [DR.UI.characterPortrait('robot', 92)]));
    box.appendChild(el('p', { class: 'tl-bubble' }));
  }

  // 임무 카드: 썸네일 + 한 줄 미끼 + 상태(저장에서: 완료 / 진행 중 / 아직). 접근성 이름은 예전 칩 글자 그대로
  var MISSION_CARDS = [
    ['m1', '첫 번째 임무 · 분실물 센터', '보관함에 있는 우산이 왜 목록엔 없을까?', 'assets/title/mission-m1.webp'],
    ['m2', '두 번째 임무 · 분리배출', '캔 사이에 숨은 건전지, AI가 찾을까?', 'assets/title/mission-m2.webp'],
    ['m3', '세 번째 임무 · 길 안내', '몇 년 전 사진으로 길을 알려 준다면?', 'assets/title/mission-m3.webp'],
    ['m4', '네 번째 임무 · 채점', '맞게 쓴 답에 ✕가 찍힌다면?', 'assets/title/mission-m4.webp']
  ];
  function missionStatus(id) {
    var rec = DR.App && DR.App.records && DR.App.records[id], s = DR.Save.load();
    if (s && s.mission === id) return '진행 중';
    if (rec && rec.cleared) return '완료';
    return '아직';
  }
  function missionThumb(m, src) {
    if (src) return src;
    return missionThumbScene(m, 'S1'); // 썸네일 그림이 없는 임무는 코드 그림
  }

  // 연습 카드: 저장된 진행을 건드리지 않고 튜토리얼만(세이브가 없으면 [시작하기]와 같은 처음 흐름). 임무 고르기 맨 앞
  function practiceCard() {
    var first = !DR.Save.hasSave(), rec = DR.App.records && DR.App.records.tutorial, s = DR.Save.load();
    var status = (rec && rec.cleared) || (s && s.tutorialDone) ? '완료' : '아직';
    var b = el('button', { id: 'btn-practice', class: 'mission-card practice-card' + (first ? ' is-first' : ''), type: 'button', 'aria-label': '연습 · 러너 자격 시험', 'aria-describedby': 'mc-practice-hook mc-practice-status', 'data-status': status }, [
      el('img', { class: 'mc-thumb', src: 'assets/title/mission-practice.webp', alt: '' }),
      el('span', { class: 'mc-body' }, [
        el('b', { class: 'mc-title', text: '연습 · 러너 자격 시험' }),
        el('span', { id: 'mc-practice-hook', class: 'mc-hook', text: '개 5장, 고양이 5장. 달리기 손부터 풀어 볼까?' }),
        el('span', { id: 'mc-practice-status', class: 'mc-status', text: status }),
        first ? el('span', { class: 'mc-first', text: '처음이라면 여기부터' }) : null
      ])
    ]);
    b.addEventListener('click', function () {
      DR.Sfx.unlock(); DR.Sfx.play('ui');
      leave(first ? DR.App.startTutorial : DR.App.practiceTutorial);
    });
    return b;
  }
  function missionThumbScene(id, scene) {
    try { return DR.CardArt.scene(DR.Missions[id], scene, 'neutral', 320).toDataURL(); } catch (e) { return ''; }
  }

  // 임무 고르기 — 팀원이 반복해서 볼 때 앞을 다시 하지 않게(spec §6). 고르면 그 임무 도입부터(저장된 진행은 브리핑에서 덮어씀)
  function renderMissionPick() {
    var box = document.getElementById('title-missions');
    if (!box) return;
    box.innerHTML = '';
    // 2026-11-26 사용자 결정: 학생은 임무를 고르지 않고 [시작하기] → 연습(튜토리얼) → 첫 번째 임무 … 순서대로 간다.
    // 임무 고르기는 검토·테스트용으로만 — 주소 끝에 ?pick=1(또는 테스트의 window.__DR_PICK)일 때만 보인다
    var pick = !!window.__DR_PICK || /[?&]pick=1(&|$)/.test(location.search);
    box.hidden = !pick;
    if (!pick) return;
    box.appendChild(el('span', { class: 'title-missions-label', text: '임무 고르기' }));
    box.appendChild(practiceCard());
    var next = nextUp();
    MISSION_CARDS.forEach(function (p) {
      if (!DR.Missions[p[0]]) return;
      var status = missionStatus(p[0]), isNext = next === p[0];
      var b = el('button', { id: 'btn-' + p[0], class: 'mission-card' + (isNext ? ' is-next' : ''), type: 'button', 'aria-label': p[1], 'aria-describedby': 'mc-' + p[0] + '-hook mc-' + p[0] + '-status' + (isNext ? ' mc-' + p[0] + '-next' : ''), 'data-status': status }, [
        el('img', { class: 'mc-thumb', src: missionThumb(p[0], p[3]), alt: '' }),
        el('span', { class: 'mc-body' }, [
          el('b', { class: 'mc-title', text: p[1] }),
          el('span', { id: 'mc-' + p[0] + '-hook', class: 'mc-hook', text: p[2] }),
          el('span', { id: 'mc-' + p[0] + '-status', class: 'mc-status', text: status }),
          isNext ? el('span', { id: 'mc-' + p[0] + '-next', class: 'mc-next', text: '다음은 여기' }) : null
        ])
      ]);
      b.addEventListener('click', function () {
        DR.Sfx.unlock(); DR.Sfx.play('ui');
        var saved = DR.Save.load();
        if (!(saved && saved.mission)) { leave(function () { DR.App.startMission(p[0]); }); return; }
        // 저장된 진행이 있으면 먼저 묻는다(옆의 '처음부터'와 같은 결 — 이어 하려던 학생의 진행을 지키게)
        DR.UI.modal({
          title: p[1].split(' · ')[0] + '부터 할까요?',
          body: [el('p', { text: '저장된 진행은 지워져요. 하던 걸 이어 하려면 [이어하기]를 누르세요.' })],
          actions: [{ text: p[1].split(' · ')[0] + ' 시작', primary: true, onClick: function () { leave(function () { DR.App.startMission(p[0]); }); } }, { text: '취소' }]
        });
      });
      box.appendChild(b);
    });
  }

  // 진행 중인 임무가 없을 때 이어 갈 임무(기록에서 안 깬 첫 임무) — 튜토리얼이나 임무를 하나라도 끝낸 적이 있을 때만. 다 깼거나 처음이면 null
  function nextUp() {
    var s = DR.Save.load();
    if ((s && s.mission) || !DR.Save.hasSave()) return null;
    return DR.Save.nextMission(DR.App.records || {});
  }

  // 임무를 끝낸 뒤의 활동(마지막 대화 → 챕터 끝 → 도시 복구 → 임무 완료 화면)을 하다 나갔나(DR.Save.ending, 리뷰 2026-11-10 ③) — 기록이 남은 임무만
  function endingUp() {
    var e = DR.Save.ending();
    return e && DR.Missions[e.mission] && DR.App.records && DR.App.records[e.mission] && DR.App.records[e.mission].cleared ? e : null;
  }
  function endingText(e) { return DR.Save.missionName(e.mission) + ' · ' + (e.step >= 1 && e.step <= 3 ? '챕터 끝부터' : '임무 마무리부터'); }

  // 이어하기 아래: 지금 어디까지 했는지(예: '2임무 · 검수부터')
  var SCREEN_TEXT = { briefing: '브리핑부터', inspect: '검수부터', result: '결과부터', prep: '보충 준비부터' };
  function progressText(s) {
    var m = s.mission === 'tutorial' ? '튜토리얼' : DR.Save.missionName(s.mission);
    return m + ' · ' + (SCREEN_TEXT[s.screen] || '이어서');
  }

  // (타이틀 왼쪽 위 "도시 n/5" 배지는 뺐다 — 플레이테스트 2026-11-12. 임무 뒤 도시 복구 화면과 DR.UI.cityDots는 그대로)
  function renderTitle() {
    renderHeroPick();
    renderMissionPick();
    renderGuide();
    var progEl = document.getElementById('title-progress');
    if (progEl) progEl.hidden = true;
    var box = document.getElementById('title-actions');
    if (!box) return;
    box.innerHTML = '';
    var s = DR.Save.load();
    if (s && s.mission) {
      var cont = el('button', { id: 'btn-continue', class: 'btn btn-primary', type: 'button', text: '이어하기' });
      cont.addEventListener('click', function () { DR.Sfx.unlock(); DR.Sfx.play('ui'); leave(function () { DR.App.resume(s); }); });
      var fresh = el('button', { id: 'btn-fresh', class: 'btn', type: 'button', text: '처음부터' });
      fresh.addEventListener('click', function () { DR.Sfx.play('ui'); startChoice(true); });
      box.appendChild(cont); box.appendChild(fresh);
      var prog = document.getElementById('title-progress');
      if (prog) { prog.textContent = progressText(s); prog.hidden = false; }
    } else if (endingUp()) {
      // 임무는 끝냈고 뒤 활동(챕터 끝·마무리)을 하다 나감: 그 자리부터. 다 깬 뒤(4 임무)에도 이쪽이 먼저 — 마무리 질문·비교표를 다시 본다
      var ending = endingUp();
      var contE = el('button', { id: 'btn-continue', class: 'btn btn-primary', type: 'button', text: '이어하기' });
      contE.addEventListener('click', function () { DR.Sfx.unlock(); DR.Sfx.play('ui'); leave(function () { DR.App.resumeEnding(ending); }); });
      var freshE = el('button', { id: 'btn-fresh', class: 'btn', type: 'button', text: '처음부터' });
      freshE.addEventListener('click', function () { DR.Sfx.play('ui'); startChoice(true); });
      box.appendChild(contE); box.appendChild(freshE);
      var progE = document.getElementById('title-progress');
      if (progE) { progE.textContent = endingText(ending); progE.hidden = false; }
    } else if (DR.Save.hasSave() && DR.Save.allCleared(DR.App.records || {})) {
      // 다 깸: 처음부터 다시(확인 창 — 기록이 지워진다)
      var again = el('button', { id: 'btn-restart', class: 'btn btn-primary', type: 'button', text: '처음부터 다시' });
      again.addEventListener('click', function () { DR.Sfx.unlock(); DR.Sfx.play('ui'); startChoice(true); });
      box.appendChild(again);
      if (root.GameCertificate) root.GameCertificate.mount(box);
    } else if (nextUp()) {
      // 임무를 끝내고 다시 들어옴: 기록에서 안 깬 첫 임무부터(저장된 진행이 없으니 바로 그 임무 도입)
      var nid = nextUp();
      var goNext = el('button', { id: 'btn-resume-next', class: 'btn btn-primary', type: 'button', text: DR.Save.missionName(nid) + '부터 이어하기' });
      goNext.addEventListener('click', function () { DR.Sfx.unlock(); DR.Sfx.play('ui'); leave(function () { DR.App.startMission(nid); }); });
      var fresh2 = el('button', { id: 'btn-fresh', class: 'btn', type: 'button', text: '처음부터' });
      fresh2.addEventListener('click', function () { DR.Sfx.play('ui'); startChoice(true); });
      box.appendChild(goNext); box.appendChild(fresh2);
    } else {
      var start = el('button', { id: 'btn-start', class: 'btn btn-primary', type: 'button', text: '시작하기' });
      start.addEventListener('click', function () {
        DR.Sfx.unlock(); DR.Sfx.play('ui');
        if (s && s.tutorialDone) startChoice(false); else leave(DR.App.startTutorial);
      });
      box.appendChild(start);
    }
    var lead = document.querySelector('.title-lead');
    if (lead) lead.innerHTML = box.querySelector('#btn-start') && !(s && s.tutorialDone)
      ? 'AI가 강아지를 보고 고양이래.<br>가방 10칸에 어떤 사진을 담아 올래?'
      : '도시의 AI는 네가 모은 자료로 배워.<br>이번에는 어떤 자료를 가져올래?';
    if (DR.TitleScene && DR.App.screen === 'title') DR.TitleScene.start();
  }

  DR.Shell = { saveNotice: saveNotice, openPause: openPause, renderTitle: renderTitle, isPaused: function () { return !!menu; } };
})(window);
