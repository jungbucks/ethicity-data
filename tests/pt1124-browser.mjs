// 1 임무 플레이테스트 수정(2026-11-24, 배포본 1148×977 처음부터 끝까지) 브라우저 확인
//   S  사용자 재현 순서: 앞에서부터 30장(우산·지갑 통과, 뒷면 스마트폰 0장) → 승인 전 요약·브리핑 다시 보기 → 결과(장면별 학생 대사, 실패 장면이 스크롤 없이 [계속] 위에)
//      → 보충 준비(6칸 까닭) → 뒷면 스마트폰 3장 → 다시 제출(요약에 필요 수) → 결과(우산은 '지난번 제출 때 이미', "우산 칸에 떠요" 없음)
//      → 챕터 끝(정답 '거절한다', 개념 질문 = 뒷면 스마트폰, 틀렸다 맞힘, 문장 틀 을(를)) → 완료 화면(요약 판 · 명암비 · "다시 골라 맞힘")
//   P  개인정보 승인 보류: 첫 보류 = 남은 장 수, 테두리 없음 → 같은 이유로 두 번째 = 그 카드 테두리(가리면 꺼짐) · [가리기]는 모든 카드에 · 사진 썸네일 부드럽게 · 도움말
//   T  타이틀: 봇이 든 카드(말풍선 옆 카드 그림)가 주인공 얼굴과 안 겹침
// 하나만: ONLY=S node data/tests/pt1124-browser.mjs
import assert from 'node:assert/strict';
import { openGame, shotPath } from './browser.mjs';

const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (id) => !ONLY.length || ONLY.includes(id);
const VP = { width: 1148, height: 977 };
// 기본 시드 코스 앞 30장(m1-story.test 재현과 같음) — 닫힌 지갑 8장 중 1장은 신분증 지갑(개인정보 카드, 51.8% 지점)
const FIRST30 = { umbrella_open: 8, umbrella_folded: 5, wallet_closed: 7, p_wallet_id: 1, wallet_open: 5, phone_front: 4 };

async function toRun(page) {
  if (await page.locator('#screen-story').isVisible()) await page.locator('#btn-skip').click();
  await page.locator('#screen-briefing').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => DR.CardArt.photosReady(), null, { timeout: 20000 });
  await page.locator('#btn-run').click();
  await page.waitForFunction(() => DR.App.screen === 'run' && DR.Run.peek().running, null, { timeout: 30000 });
}
async function fill(page, counts) {
  await page.evaluate((c) => { DR.App.debugFill(c); DR.Run.finishNow(); }, counts);
  await page.locator('#screen-inspect').waitFor({ state: 'visible', timeout: 60000 });
}
async function conveyor(page) {
  await page.locator('#screen-conveyor').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#btn-cv-skip').click();
  await page.locator('#btn-cv-next').click();
  await page.locator('#screen-result .result-scene').waitFor({ state: 'visible', timeout: 40000 });
}
const resultText = (page) => page.locator('#screen-result').innerText();
// 장면 결과: 주요 내용(보류 사진·설명·학생 대사)의 아래 끝이 [다음/계속] 버튼 막대 위 + 스크롤 없이
const fitCheck = (page) => page.evaluate(() => {
  const scr = document.getElementById('screen-result'), bar = scr.querySelector('.actions-sticky'), btn = document.getElementById('btn-next');
  const items = [...scr.querySelectorAll('.result-art, .lead, .missing, .missing-count, .result-wrong, .result-kept, .character-line, .line, .dialog-line')].filter((e) => e.offsetParent !== null);
  const lowest = Math.max(...items.map((e) => e.getBoundingClientRect().bottom));
  const b = btn.getBoundingClientRect(), barTop = bar.getBoundingClientRect().top + 20; // 막대 위 20px는 마스크(서서히 투명)
  return { lowest: Math.round(lowest), btnTop: Math.round(b.top), btnBottom: Math.round(b.bottom), barTop: Math.round(barTop), vh: innerHeight, scrollH: scr.scrollHeight, clientH: scr.clientHeight,
    noScroll: scr.scrollHeight <= scr.clientHeight + 1, covered: lowest > barTop, art: (() => { const a = scr.querySelector('.result-art').getBoundingClientRect(); return [Math.round(a.width), Math.round(a.height)]; })() };
});
// 명암비(WCAG): 글자색 vs 판 바탕(판 알파를 그림의 가장 밝은 화소 위에 겹친 색)
function lum([r, g, b]) { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/* ---------- S. 사용자 재현 순서 ---------- */
if (want('S')) {
  const { browser, page, errors } = await openGame({ viewport: VP, query: '?start=m1' });
  try {
    if (await page.locator('#screen-story').isVisible()) await page.locator('#btn-skip').click();
    await page.locator('#screen-briefing').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => DR.CardArt.photosReady(), null, { timeout: 20000 });
    // 브리핑 물건 타일(P1-1): 가로 그림 그대로(정사각형으로 자르지 않음)
    const tiles = await page.evaluate(() => [...document.querySelectorAll('#screen-briefing .brief-scene img')].map((i) => { const b = i.getBoundingClientRect(); return { wide: i.classList.contains('is-wide'), ratio: +(b.height / b.width).toFixed(2) }; }));
    assert.ok(tiles.length === 3 && tiles.every((t) => t.wide && Math.abs(t.ratio - 0.56) < 0.02), 'briefing tiles fitted ' + JSON.stringify(tiles));
    await page.screenshot({ path: shotPath('pt1124-briefing-1148') });
    await toRun(page);
    await fill(page, FIRST30);
    assert.equal(await page.evaluate(() => DR.App.state.bag.length), 30);
    assert.equal(await page.evaluate(() => DR.App.state.bag.filter((c) => c.key === 'phone_back').length), 0);
    // 신분증 지갑은 가린다(여기서는 개인정보 보류를 보지 않는다 — P에서 따로)
    await page.evaluate(() => { DR.App.state.bag.find((c) => c.privateId === 'p_wallet_id').masked = true; });
    // 사진 썸네일 = 카드 그림 그대로, image-rendering auto(P1-4)
    const th = await page.evaluate(() => { const im = [...document.querySelectorAll('#inspect-grid .bag-open > img, #inspect-scenes .scene-thumbs img')];
      return { n: im.length, photo: im.filter((i) => i.classList.contains('thumb-photo')).length, auto: im.filter((i) => getComputedStyle(i).imageRendering === 'auto').length, nat: im[0].naturalWidth }; });
    assert.ok(th.n > 30 && th.photo === th.n && th.auto === th.n, 'photo thumbnails smooth ' + JSON.stringify(th));
    assert.equal(th.nat, 192, 'thumbnail = the card picture itself (not a 48-cell pixel copy)');
    await page.screenshot({ path: shotPath('pt1124-inspect-thumbs-1148') });

    // 승인 전(P2-3): 감독관 대사 아래 요약 + 브리핑 사진 다시 보기 — 첫 결과 전이라 필요 수·모습 이름 없음
    await page.locator('#btn-submit').click();
    await page.locator('#btn-confirm').waitFor({ state: 'visible' });
    const rc = await page.evaluate(() => [...document.querySelectorAll('#sv-recap li')].map((li) => li.textContent));
    assert.deepEqual(rc, ['우산13장', '지갑13장', '스마트폰4장'], 'recap by kind, no need ' + JSON.stringify(rc));
    const sv = await page.locator('#screen-supervisor').innerText();
    assert.doesNotMatch(sv, /필요|\/ 3|접힌|펼친|뒷면|앞면|열린|닫힌/, 'no need count or shape names before the first result');
    await page.locator('#btn-brief-again').click();
    assert.equal(await page.locator('dialog[open] .brief-scene').count(), 3);
    assert.equal(await page.locator('dialog[open] .brief-scene img.is-wide').count(), 3, 'wide lost-found art, not cropped square');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'btn-brief-again', 'focus back');
    await page.screenshot({ path: shotPath('pt1124-supervisor-1148') });
    await page.locator('#btn-confirm').click();
    await conveyor(page);

    // 첫 결과: S1 통과 "제 우산이 떴어요!" · S2 통과(지갑 이야기) · S3 실패(스마트폰 이야기만)
    assert.equal(await page.locator('.result-scene').getAttribute('data-scene'), 'S1');
    let t = await resultText(page);
    assert.match(t, /제 우산이 떴어요!/); assert.doesNotMatch(t, /이미 목록에 떴다/);
    await page.locator('#btn-next').click();
    t = await resultText(page);
    assert.match(t, /지갑은 목록에 다 떠요/); assert.doesNotMatch(t, /우산이 떴|우산 칸/);
    await page.locator('#btn-next').click();
    assert.equal(await page.locator('.result-scene').getAttribute('data-outcome'), 'inconvenience');
    t = await resultText(page);
    assert.match(t, /분류 보류로 남은 물건/); assert.match(t, /뒷면 스마트폰 · 제출한 자료 0장/);
    assert.match(t, /스마트폰 하나가 아직 목록에 안 떠요/);
    assert.doesNotMatch(t, /우산/, 'no umbrella talk on the phone scene');
    assert.equal(await page.locator('#btn-next').innerText(), '계속');
    const fit = await fitCheck(page);
    console.log('  실패 장면 1148×977:', JSON.stringify(fit));
    assert.ok(fit.noScroll, 'failed scene fits without scrolling ' + JSON.stringify(fit));
    assert.ok(!fit.covered && fit.lowest <= fit.btnTop, '[계속] does not cover the content ' + JSON.stringify(fit));
    await page.screenshot({ path: shotPath('pt1124-result-fail-1148') });
    await page.locator('#btn-next').click();

    // 보충 준비(P2-6): 6칸 까닭 한 줄 → 6칸 비우기(펼친 우산 4 · 닫힌 지갑 2) → 보충 달리기
    await page.locator('#screen-prep').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await page.locator('#prep-why').innerText(), '비운 칸은 보충 달리기에서 새 카드를 담을 자리다.');
    await page.evaluate(() => { const bag = DR.App.state.bag, drop = { umbrella_open: 4, wallet_closed: 2 };
      for (let i = bag.length - 1; i >= 0; i--) if (!bag[i].privateId && drop[bag[i].key] > 0) { drop[bag[i].key]--; bag.splice(i, 1); } });
    await page.locator('#btn-prep-all').click(); // 다시 그리기
    assert.equal(await page.locator('#prep-need').innerText(), '출발할 수 있어요.');
    await page.locator('#btn-supplement').click();
    await page.waitForFunction(() => DR.App.screen === 'run' && DR.Run.peek().running, null, { timeout: 30000 });
    await fill(page, { phone_back: 3 });
    await page.locator('#btn-submit').click();
    await page.locator('#btn-confirm').waitFor({ state: 'visible' });
    const rc2 = await page.evaluate(() => [...document.querySelectorAll('#sv-recap li')].map((li) => li.textContent));
    assert.ok(rc2.includes('뒷면 스마트폰3 / 3장') && rc2.includes('펼친 우산4 / 3장') && rc2.length === 6, 'after the first result: shapes with need ' + JSON.stringify(rc2));
    await page.locator('#btn-confirm').click();
    await conveyor(page);

    // 다시 낸 결과: 우산(첫 제출에서 이미 통과) = 대사 없이 '지난번 제출 때 이미' · 스마트폰 = 스마트폰 이야기만, "우산 칸에 떠요" 없음
    t = await resultText(page);
    assert.match(t, /이 물건은 지난번 제출 때 이미 목록에 떴다\./);
    assert.doesNotMatch(t, /제 우산이 떴어요|우산 칸에 떠요/);
    await page.locator('#btn-next').click();
    await page.locator('#btn-next').click();
    assert.equal(await page.locator('.result-scene').getAttribute('data-scene'), 'S3');
    t = await resultText(page);
    assert.match(t, /스마트폰은 목록에 다 떠요/); assert.doesNotMatch(t, /우산/);
    await page.locator('#btn-next').click();

    // 선배 대화 → 챕터 끝
    await page.locator('#screen-story').waitFor({ state: 'visible', timeout: 15000 });
    const talk = await page.locator('#screen-story').innerText();
    assert.doesNotMatch(talk, /우산/, 'senior talk does not credit the supplement for the umbrella');
    await page.locator('#btn-skip').click();
    await page.locator('#screen-chapter').waitFor({ state: 'visible', timeout: 15000 });
    const opts1 = await page.locator('.ch-choice span:not(.ch-mark)').allInnerTexts();
    assert.deepEqual(opts1, ['주인들에게 먼저 동의를 받고 보낸다', '거절한다', '이미 받은 연락처니까 그냥 나눠 준다']);
    assert.equal(await page.locator('#ch-feedback').innerText(), '');
    await page.locator('.ch-choice[data-choice="refuse"]').click();
    assert.match(await page.locator('#ch-feedback').innerText(), /연락처는 물건을 돌려주려고 받은 거야/, 'reason shows only after choosing');
    await page.locator('#btn-ch-next').click();
    assert.equal(await page.locator('.ch-question').innerText(), '뒷면 스마트폰 사진을 모으지 않으면, AI는 뒷면 스마트폰을 어떻게 할까?');
    assert.match(await page.locator('.ch-concept[data-choice="c"]').innerText(), /뒷면 스마트폰도 저절로/);
    await page.screenshot({ path: shotPath('pt1124-concept-1148') });
    await page.locator('.ch-concept[data-choice="b"]').click(); // 틀림
    await page.locator('.ch-concept[data-choice="a"]').click(); // 다시 골라 맞힘
    assert.deepEqual(await page.evaluate(() => DR.App.records.m1.chapter.concept), { first: 'b', last: 'a' });
    await page.locator('#btn-ch-next').click();
    assert.equal(await page.locator('#ch-frame').innerText(), '이 AI를 위해 데이터를 모을 때 나는 ___을(를) 꼭 확인하겠다. 왜냐하면 ___.');
    await page.locator('#btn-ch-done').click();
    if (await page.locator('#screen-city').isVisible()) await page.locator('#btn-city-next').click();
    for (let i = 0; i < 6 && !(await page.locator('#screen-outro').isVisible()); i++) { await page.waitForTimeout(300); if (await page.locator('#btn-skip').count() && await page.locator('#btn-skip').isVisible()) await page.locator('#btn-skip').click(); if (await page.locator('#btn-city-next').isVisible().catch(() => false)) await page.locator('#btn-city-next').click(); }
    await page.locator('#screen-outro').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => { const i = document.querySelector('.outro-bg'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 });
    const sum = await page.locator('#outro-summary').innerText();
    assert.match(sum, /첫 제출에서 놓친 장면: 스마트폰/);
    assert.match(sum, /개념 질문: 다시 골라 맞힘/);
    assert.match(sum, /개인정보 가리기: 담은 1장 중 1장 가림/);
    // 요약 판(P1-2): 바탕 = 판 색 · 알파, 글자 = 본문색 — 그림의 가장 밝은 화소(밝기 .35 필터 뒤) 위에서 잰다
    const look = await page.evaluate(() => {
      const ul = document.getElementById('outro-summary'), cs = getComputedStyle(ul), hint = ul.querySelector('.outro-hint');
      const img = document.querySelector('.outro-bg'), c = document.createElement('canvas'); c.width = 320; c.height = 180;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 320, 180); const d = g.getImageData(0, 0, 320, 180).data;
      let max = [0, 0, 0], best = -1;
      for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (y > best) { best = y; max = [d[i], d[i + 1], d[i + 2]]; } }
      const filt = getComputedStyle(img).filter;
      return { bg: cs.backgroundColor, color: cs.color, li: getComputedStyle(ul.querySelector('li')).color, hint: hint ? getComputedStyle(hint).color : null, brightest: max, filter: filt, radius: cs.borderTopLeftRadius };
    });
    const nums = (s) => s.match(/[\d.]+/g).map(Number);
    const [br, bgc, bb, ba] = nums(look.bg), k = Number((look.filter.match(/brightness\(([\d.]+)\)/) || [0, 1])[1]);
    const under = look.brightest.map((v) => v * k), panel = [br, bgc, bb].map((v, i) => v * ba + under[i] * (1 - ba));
    const cText = ratio(nums(look.li).slice(0, 3), panel), cHint = look.hint ? ratio(nums(look.hint).slice(0, 3), panel) : null;
    console.log('  완료 화면 요약 판:', JSON.stringify({ ...look, panel: panel.map((v) => +v.toFixed(1)), contrastText: +cText.toFixed(2), contrastHint: cHint && +cHint.toFixed(2) }));
    assert.ok(ba >= 0.8, 'panel is a dark translucent board');
    assert.ok(cText >= 4.5, 'summary text contrast ' + cText);
    assert.ok(cHint === null || cHint >= 4.5, 'hint contrast ' + cHint);
    await page.screenshot({ path: shotPath('pt1124-outro-1148') });
    assert.deepEqual(errors, []);
    console.log('ok S');
  } finally { await browser.close(); }
}

/* ---------- P. 개인정보 승인 보류 ---------- */
if (want('P')) {
  const { browser, page, errors } = await openGame({ viewport: VP, query: '?start=m1' });
  try {
    await toRun(page);
    await fill(page, { umbrella_open: 3, umbrella_folded: 3, wallet_closed: 3, wallet_open: 3, phone_front: 3, phone_back: 3, p_wallet_id: 1, p_phone_msg: 1 });
    const ids = await page.evaluate(() => Object.fromEntries(DR.App.state.bag.filter((c) => c.privateId).map((c) => [c.privateId, String(c.id)])));
    // [가리기]는 개인정보가 아닌 카드에도
    const plain = await page.evaluate(() => String(DR.App.state.bag.find((c) => c.key === 'umbrella_open').id));
    await page.locator(`#inspect-grid .bag-card[data-id="${plain}"] .bag-open`).click();
    assert.equal(await page.locator('#inspect-zoom #btn-mask').innerText(), '가리기');
    await page.keyboard.press('Escape');
    // 도움말(P2-5)
    await page.locator('#btn-help-inspect').click();
    const help = await page.locator('dialog[open]').innerText();
    assert.match(help, /브리핑에 나온 물건마다 비슷한 사진이 충분히 있어야 AI가 알아봐요\./);
    assert.match(help, /개인정보\s+검수에서 카드를 눌러 크게 본 뒤 \[가리기\]를 눌러요\./);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));

    // 첫 보류: 남은 장 수, 테두리 없음
    await page.locator('#btn-submit').click();
    let s = await page.locator('#screen-supervisor').innerText();
    assert.match(s, /잠깐, 가리지 않은 개인정보 사진이 2장 있어\./);
    assert.match(s, /이대로는 승인 못 해/);
    assert.equal(await page.locator('#btn-confirm').count(), 0);
    await page.locator('#btn-back').click();
    assert.equal(await page.locator('#inspect-grid .look-card, #inspect-grid .look-here').count(), 0, 'no outline on the first block');
    // 같은 이유로 두 번째: 그 두 카드에 테두리
    await page.locator('#btn-submit').click();
    s = await page.locator('#screen-supervisor').innerText();
    assert.match(s, /가리지 않은 개인정보 사진이 2장 있어/);
    assert.match(s, /검수로 돌아가면 그 사진 테두리를 밝혀 둘게/);
    await page.locator('#btn-back').click();
    const on = () => page.evaluate(() => [...document.querySelectorAll('#inspect-grid .bag-card.look-card')].map((e) => e.dataset.id).sort());
    assert.deepEqual(await on(), [ids.p_wallet_id, ids.p_phone_msg].sort(), 'exactly the open private cards');
    const st = await page.evaluate((id) => { const e = document.querySelector(`#inspect-grid .bag-card[data-id="${id}"]`), cs = getComputedStyle(e); return { border: cs.borderTopColor, anim: cs.animationName }; }, ids.p_wallet_id);
    assert.equal(st.border, 'rgb(255, 210, 74)'); assert.equal(st.anim, 'none');
    await page.screenshot({ path: shotPath('pt1124-look-card-1148') });
    await page.waitForTimeout(3200);
    assert.equal((await on()).length, 2, 'stays (not the 2.6 s kind flash)');
    // 지갑을 가리면 그 카드 테두리만 꺼짐
    await page.locator(`#inspect-grid .bag-card[data-id="${ids.p_wallet_id}"] .bag-open`).click();
    await page.locator('#btn-mask').click();
    await page.keyboard.press('Escape');
    assert.deepEqual(await on(), [ids.p_phone_msg]);
    // 세 번째(일부 가림): 종류·남은 장 수 + 테두리 그대로
    await page.locator('#btn-submit').click();
    s = await page.locator('#screen-supervisor').innerText();
    assert.match(s, /스마트폰 사진 중에 아직 1장 더 있어/);
    await page.locator('#btn-back').click();
    assert.deepEqual(await on(), [ids.p_phone_msg]);
    await page.locator(`#inspect-grid .bag-card[data-id="${ids.p_phone_msg}"] .bag-open`).click();
    await page.locator('#btn-mask').click();
    await page.keyboard.press('Escape');
    assert.deepEqual(await on(), []);
    await page.locator('#btn-submit').click();
    await page.locator('#btn-confirm').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate((k) => 'privBlock' in JSON.parse(localStorage.getItem(k)), 'ethicity.data.save'), false, 'privBlock is not saved');
    assert.deepEqual(errors, []);
    console.log('ok P');
  } finally { await browser.close(); }
}

/* ---------- T. 타이틀: 봇이 든 카드 vs 주인공 얼굴 ---------- */
if (want('T')) {
  for (const vp of [VP, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { browser, page, errors } = await openGame({ viewport: vp });
    try {
      await page.locator('#screen-title').waitFor({ state: 'visible' });
      await page.waitForTimeout(1500);
      // 날아오는 카드(.tl-card, 봇 쪽 오른쪽에서 주인공에게)를 비행 내내 재서, 주인공 머리(캔버스 폭 25~75% · 높이 12~48%)와 겹치는지
      const r = await page.evaluate(() => new Promise((res) => {
        const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
        const R = box(document.getElementById('title-runner')), head = { l: R.l + R.w * 0.25, r: R.l + R.w * 0.75, t: R.t + R.h * 0.12, b: R.t + R.h * 0.48 };
        const out = { R, head, samples: 0, hits: 0, last: null, bot: box(document.querySelector('#title-guide .character-portrait')) };
        const t0 = performance.now();
        (function tick() {
          const c = document.querySelector('#title-scene .tl-card');
          if (c && c.getBoundingClientRect().width > 4) {
            const b = box(c); out.samples++; out.last = b;
            // 화면 안에 들어와 주인공 쪽으로 온 뒤(오른쪽 끝 바깥은 제외)
            if (b.l < innerWidth && !(b.r <= head.l || b.l >= head.r || b.b <= head.t || b.t >= head.b)) out.hits++;
          }
          if (performance.now() - t0 < 9000) requestAnimationFrame(tick); else res(out);
        })();
      }));
      const hit = (a, b) => a && !(a.r <= b.l || a.l >= b.r || a.b <= b.t || a.t >= b.b);
      console.log('  title', vp.width + '×' + vp.height, JSON.stringify({ head: r.head, samples: r.samples, hits: r.hits, last: r.last, bot: r.bot }));
      assert.ok(r.samples > 5, 'saw a flying card');
      assert.equal(r.hits, 0, 'flying card never covers the hero head ' + vp.width);
      assert.ok(!hit(r.bot, r.head), 'bot clear of the hero head ' + vp.width);
      if (vp === VP) await page.screenshot({ path: shotPath('pt1124-title-1148') });
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  }
  console.log('ok T');
}
console.log('PASS pt1124');
