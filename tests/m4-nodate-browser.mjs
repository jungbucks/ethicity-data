// 4 임무 'data' → 'date' 사례 빼기(2026-12-09 사용자 결정 — 학생이 영어 철자 차이에 매달려 학습 자료·이름표의 영향을 놓쳤다) 브라우저 확인
//   ① 학생이 보는 4 임무 화면(도입 대사·브리핑·달리기·검수·크게 보기·채점 시연·장면 결과·결판·보충 준비·완료)에 'date'·'데이트'가 없다
//   ② 맞는 이름표('데이터')와 예시 2장을 갖추면 영어로 쓴 'data' 답안지가 '데이터'로 읽혀 ○ (1장뿐이면 ✕가 아니라 사람 채점)
//   ③ 잘못된 이름표(흘려 쓴 '알고리즘' + '인공지능' 이름표) 2장 → 채점 멈춤·S2 위험 → 검수에서 '알고리즘'으로 고침 → 다시 채점하면 전부 ○
import assert from 'node:assert/strict';
import { openGame, passChapter, shotPath } from './browser.mjs';

const MIN = { neat_data: 1, neat_algo: 1, neat_ai: 1, neat_ml: 1, cur_ai: 2, cur_algo: 2, alt_ai: 2, alt_data: 2, alt_ml: 2, scrawl_ml: 2 };
const DATE = /date|데이트/i;
const seen = [];
// 지금 보이는 화면의 글(그림 설명 alt·aria-label·title 포함)에 'date'가 없나
async function scan(page, where) {
  const txt = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('.screen, #inspect-zoom, [role="dialog"]').forEach((s) => {
      if (!s.offsetParent && getComputedStyle(s).position !== 'fixed') return;
      out.push(s.innerText);
      s.querySelectorAll('[alt],[aria-label],[title],[data-label]').forEach((e) => out.push([e.getAttribute('alt'), e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('data-label')].join(' ')));
    });
    return out.join('\n');
  });
  assert.ok(txt.length > 20, where + ': nothing read');
  assert.ok(!DATE.test(txt), where + ': ' + (txt.match(/.{0,40}(date|데이트).{0,40}/i) || [''])[0]);
  seen.push(where);
}
async function fillAndInspect(page, fill) {
  await page.evaluate((c) => { DR.App.debugFill(c); DR.Run.finishNow(); }, fill);
  await page.locator('#screen-inspect').waitFor({ state: 'visible', timeout: 4000 });
}
async function submit(page) { await page.locator('#btn-submit').click(); await page.locator('#btn-confirm').click(); }
async function results(page, where) {
  const out = [];
  for (let n = 0; n < 8 && await page.locator('#screen-result .result-scene').isVisible(); n++) {
    const s = page.locator('#screen-result .result-scene');
    out.push({ scene: await s.getAttribute('data-scene'), outcome: await s.getAttribute('data-outcome'), text: await page.locator('#screen-result').innerText() });
    await scan(page, where + ' 결과 ' + out[out.length - 1].scene);
    await page.locator('#btn-next').click();
  }
  return out;
}
async function dialogue(page, where) {
  const lines = [];
  for (let n = 0; n < 30 && await page.locator('#screen-story').isVisible(); n++) {
    lines.push(await page.locator('#screen-story .dialog-text').innerText());
    await page.locator('#screen-story .dialog').click();
  }
  assert.ok(!lines.some((t) => DATE.test(t)), where + ': ' + lines.join(' / '));
  seen.push(where + '(' + lines.length + '줄)');
  return lines;
}
const sheets = (page) => page.locator('#screen-grade .gr-item').evaluateAll((els) => els.map((e) => ({ id: e.dataset.id, correct: e.dataset.correct, text: e.innerText.replace(/\s+/g, ' ') })));

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const w = viewport.width;
  const { browser, page, errors } = await openGame({ viewport, query: '?start=m4', hasTouch: w < 500 });
  try {
    // ── ① 데이터 · 코스 · 화면
    const data = await page.evaluate(() => {
      const m = DR.Missions.m4, c = DR.Stream.build(m, DR.config, { seed: m.seed });
      const cards = c.items.filter((i) => i.kind === 'card');
      return {
        json: JSON.stringify(m), n: cards.length,
        labels: Array.from(new Set(cards.map((i) => DR.Cards.cardLabel(m, i)))).sort(),
        fakes: cards.filter((i) => i.fakeId).reduce((o, i) => { o[i.fakeId] = (o[i.fakeId] || 0) + 1; return o; }, {}),
        data: cards.filter((i) => i.key === 'alt_data').map((i) => DR.Cards.cardLabel(m, i))
      };
    });
    assert.ok(!DATE.test(data.json), 'mission data');
    assert.equal(data.n, 46, 'course still 46 cards');
    assert.deepEqual(data.labels, ['?', 'AI(보기에 없는 낱말)', '데이터', '머신러닝', '알고리즘', '인공지능']);
    assert.deepEqual(data.fakes, { x_scribble: 2, x_neat_algo: 2, x_neat_data: 2, x_algo_ai: 4, x_ai_algo: 1, x_ai_raw: 2 });
    assert.deepEqual(data.data, ['데이터', '데이터', '데이터'], "'data' answers carry the 데이터 label");
    await dialogue(page, '도입 대사');
    await page.locator('#screen-briefing').waitFor({ state: 'visible' });
    await scan(page, '브리핑');
    assert.match(await page.locator('#screen-briefing').innerText(), /'data'처럼 영어로 쓴 답/);
    await page.locator('#btn-run').click();
    await page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 8000 });
    await scan(page, '달리기');
    // 가방에 모든 종류(가짜 6종·"?" 포함) — 검수 격자와 크게 보기
    const all = { ...MIN, x_scribble: 1, x_neat_algo: 1, x_neat_data: 1, x_algo_ai: 2, x_ai_algo: 1, x_ai_raw: 1, q_ai: 1, q_algo: 1 };
    await fillAndInspect(page, all);
    await scan(page, '검수');
    for (const key of ['alt_data', 'x_algo_ai', 'x_ai_raw', 'q_ai']) {
      await page.locator('#inspect-grid .bag-card[data-key="' + key + '"] .bag-open').first().click();
      await page.locator('#inspect-zoom').waitFor({ state: 'visible' });
      await scan(page, '크게 보기 ' + key);
      if (key === 'alt_data') {
        assert.equal(await page.locator('#inspect-zoom [data-relabel="data"]').getAttribute('aria-pressed'), 'true', "'data' card: 데이터 is the pressed label");
        if (w > 1000) await page.screenshot({ path: shotPath('m4-nodate-zoom-data-' + w) });
      }
      await page.keyboard.press('Escape');
    }
    // 가짜를 모두 뺀다 → ② 로 이어짐(맞는 이름표 + 예시 2장씩 = MIN)
    for (const key of ['x_scribble', 'x_neat_algo', 'x_neat_data', 'x_algo_ai', 'x_ai_algo', 'x_ai_raw', 'q_ai', 'q_algo']) {
      while (await page.locator('#inspect-grid .bag-card[data-key="' + key + '"] .btn-remove').count()) await page.locator('#inspect-grid .bag-card[data-key="' + key + '"] .btn-remove').first().click();
    }
    assert.equal(await page.locator('#inspect-grid .bag-card').count(), 16);
    await page.evaluate(() => { DR.config.conveyor.step = 0.05; });
    await submit(page);
    // ── ② 'data' 답안지 = '데이터' · ○
    await page.locator('#screen-grade').waitFor({ state: 'visible' });
    await page.locator('#btn-gr-next').waitFor({ state: 'visible', timeout: 20000 });
    await scan(page, '채점 시연(통과)');
    const ok = await sheets(page);
    assert.equal(ok.length, 13);
    assert.ok(ok.every((s) => s.correct === 'true'), JSON.stringify(ok.filter((s) => s.correct !== 'true')));
    const d = ok.find((s) => s.id === 'gr10');
    assert.match(d.text, /학생이 쓴 답: 'data' \(= 데이터\)/, d.text);
    assert.match(d.text, /AI가 읽은 낱말: 데이터/, d.text);
    console.log('  ② ' + w + ' gr10:', d.text);
    await page.screenshot({ path: shotPath('m4-nodate-grade-pass-' + w), fullPage: true });
    await page.locator('#btn-gr-next').click();
    const res = await results(page, '통과');
    assert.deepEqual(res.map((r) => r.outcome), ['pass', 'pass', 'pass', 'pass']);
    assert.ok(res[2].text.includes("'AI'·'data'·띄어 쓴 '머신 러닝'도 보기 낱말과 같은 답으로 읽었다."), res[2].text);
    await dialogue(page, '결판(통과)');
    assert.deepEqual(errors.filter((e) => !/__missing__/.test(e)), []);
  } finally { await browser.close(); }

  // ── ②′ 'data' 예시가 1장뿐이면: ✕가 아니라 사람 채점(불편) / ③ 잘못된 이름표 찾아 고치고 다시 채점
  const g = await openGame({ viewport, query: '?start=m4', hasTouch: w < 500 });
  try {
    const page = g.page;
    await page.locator('#btn-skip').click();
    await page.locator('#screen-briefing').waitFor({ state: 'visible' });
    await page.locator('#btn-run').click();
    await page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 8000 });
    await fillAndInspect(page, { ...MIN, alt_data: 1, x_algo_ai: 2 });
    // 틀린 이름표 카드는 겉으로는 평범한 '인공지능' 이름표 — 크게 보면 손글씨는 '알고리즘'
    const bad = page.locator('#inspect-grid .bag-card[data-key="x_algo_ai"]');
    assert.equal(await bad.count(), 2);
    assert.deepEqual(await bad.locator('.bag-label').allInnerTexts(), ['인공지능', '인공지능']);
    await page.evaluate(() => { DR.config.conveyor.step = 0.05; });
    await submit(page);
    await page.locator('#screen-grade').waitFor({ state: 'visible' });
    await page.locator('#gr-stop').waitFor({ state: 'visible', timeout: 20000 });
    await scan(page, '채점 시연(멈춤)');
    if (w > 1000) await page.screenshot({ path: shotPath('m4-nodate-grade-stop-' + w) });
    await page.locator('#btn-gr-resume').click();
    await page.locator('#btn-gr-next').waitFor({ state: 'visible', timeout: 20000 });
    await scan(page, '채점 시연(실패)');
    const first = await sheets(page);
    const wrong = first.filter((s) => s.correct !== 'true');
    // gr4(흘려 쓴 인공지능 → 알고리즘)도 함께 틀린다 — 흘림 글씨 장면(S2)이 위험이면 그 장면의 위험 답안지가 다 멈춘다(전부터의 규칙 danger:S2)
    assert.deepEqual(wrong.map((s) => s.id).sort(), ['gr10', 'gr4', 'gr5']);
    assert.match(wrong.find((s) => s.id === 'gr5').text, /학생이 쓴 답: 알고리즘/);
    assert.match(wrong.find((s) => s.id === 'gr5').text, /AI가 읽은 낱말: 인공지능/);
    assert.match(wrong.find((s) => s.id === 'gr10').text, /못 읽음|사람 채점/);
    assert.doesNotMatch(wrong.find((s) => s.id === 'gr10').text, /✕가 찍혔다/);
    console.log('  ③ ' + w + ' 첫 채점 gr5:', wrong.find((s) => s.id === 'gr5').text);
    console.log('  ②′ ' + w + ' 첫 채점 gr10:', wrong.find((s) => s.id === 'gr10').text);
    await page.screenshot({ path: shotPath('m4-nodate-grade-fail-' + w), fullPage: true });
    await page.locator('#btn-gr-next').click();
    const res = await results(page, '실패');
    assert.deepEqual(res.map((r) => r.outcome), ['pass', 'danger', 'inconvenience', 'pass']);
    assert.ok(res[1].text.includes("흘려 쓴 '알고리즘'을 '인공지능'으로 읽었다."), res[1].text);
    assert.ok(res[2].text.includes("영어로 쓴 'data'를 읽지 못해 사람 채점으로 넘겼다."), res[2].text);
    await dialogue(page, '결판(선배 답안은 읽음)');
    // 보충 준비 → (달리기) → 검수: 'data' 한 장 더 담고, 틀린 이름표 두 장을 크게 보기에서 '알고리즘'으로 고친다
    await page.locator('#screen-prep').waitFor({ state: 'visible' });
    await scan(page, '보충 준비');
    const again = (await page.locator('#btn-supplement').innerText()).trim();
    await page.locator('#btn-supplement').click();
    if (again !== '다시 제출') {
      await page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 8000 });
      await scan(page, '보충 달리기');
      await page.evaluate(() => { DR.App.debugFill({ alt_data: 1 }); DR.Run.finishNow(); });
    }
    await page.locator('#screen-inspect').waitFor({ state: 'visible', timeout: 4000 });
    for (let i = 0; i < 2; i++) {
      await page.locator('#inspect-grid .bag-card[data-key="x_algo_ai"] .bag-open').nth(i).click();
      const zoom = page.locator('#inspect-zoom');
      await zoom.waitFor({ state: 'visible' });
      assert.equal(await zoom.locator('[data-relabel="ai"]').getAttribute('aria-pressed'), 'true', 'starts as 인공지능');
      if (i === 0) await page.screenshot({ path: shotPath('m4-nodate-relabel-before-' + w) });
      await zoom.locator('[data-relabel="algo"]').click();
      assert.equal(await zoom.locator('[data-relabel="algo"]').getAttribute('aria-pressed'), 'true');
      if (i === 0) { await scan(page, '크게 보기(고친 뒤)'); await page.screenshot({ path: shotPath('m4-nodate-relabel-after-' + w) }); }
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(await page.locator('#inspect-grid .bag-card[data-key="x_algo_ai"] .bag-label').allInnerTexts(), ['알고리즘', '알고리즘']);
    assert.equal(await page.locator('#inspect-grid .bag-card[data-key="alt_data"]').count(), 2);
    await scan(page, '검수(고친 뒤)');
    await submit(page);
    await page.locator('#screen-grade').waitFor({ state: 'visible' });
    await page.locator('#btn-gr-next').waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(await page.locator('#gr-stop').isVisible(), false, 'no stop after the fix');
    const second = await sheets(page);
    assert.ok(second.every((s) => s.correct === 'true'), JSON.stringify(second.filter((s) => s.correct !== 'true')));
    assert.match(second.find((s) => s.id === 'gr5').text, /AI가 읽은 낱말: 알고리즘/);
    assert.match(second.find((s) => s.id === 'gr10').text, /AI가 읽은 낱말: 데이터/);
    console.log('  ③ ' + w + ' 다시 채점 gr5:', second.find((s) => s.id === 'gr5').text);
    await scan(page, '채점 시연(다시)');
    await page.screenshot({ path: shotPath('m4-nodate-grade-again-' + w), fullPage: true });
    await page.locator('#btn-gr-next').click();
    const res2 = await results(page, '다시');
    assert.deepEqual(res2.map((r) => r.outcome), ['pass', 'pass', 'pass', 'pass']);
    await dialogue(page, '결판 뒤');
    // 도시 재연결 → 챕터 끝 → 마무리 → 완료 화면(같은 답안지 전후 비교)
    await page.locator('#screen-city').waitFor({ state: 'visible' });
    await page.waitForTimeout(900);
    await scan(page, '도시 재연결');
    await page.locator('#btn-city-next').click();
    assert.equal(await passChapter(page), true, 'chapter end');
    await dialogue(page, '의뢰인·이후');
    await dialogue(page, '마무리');
    await page.locator('#screen-outro').waitFor({ state: 'visible' });
    await scan(page, '완료 화면');
    const cmp = (await page.locator('#outro-compare').innerText()).replace(/s+/g, ' ');
    assert.match(cmp, /알고리즘/); assert.match(cmp, /이름표 고침/);
    console.log('  완료 화면 ' + w + ' 전후 비교:', cmp.slice(0, 300));
    await page.screenshot({ path: shotPath('m4-nodate-outro-' + w), fullPage: true });
    assert.deepEqual(g.errors, []);
  } finally { await g.browser.close(); }
}
console.log('m4-nodate-browser OK — 본 화면:', Array.from(new Set(seen)).join(' · '));
