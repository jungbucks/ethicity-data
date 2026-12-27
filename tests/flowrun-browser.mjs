// 딱 맞게 잡기 · 흐름 · 달리기 기록 · 다시 할 때 코스(2026-12-27) — 진짜 키 입력으로. 규칙은 flow.test, 여기는 화면과 저장
import assert from 'node:assert/strict';
import { openGame, passCity, shotPath } from './browser.mjs';

const pause = (page) => page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 8000 }).then(() => page.evaluate(() => { DR.Run.setPaused(true); DR.Run.debugSetHp(99); }));
// 자동 조종: when = 'now'(딱 맞게) | 'early'(판정 구간에 들어오자마자). want 장을 잡으면 멈춘다. 벽·불꽃은 피한다
const drive = (page, when, want, sparse) => page.evaluate(([when, want, sparse]) => {
  const items = DR.Run.course().items, cfg = DR.config, m = DR.App.state ? DR.Missions[DR.App.state.mission] : null, start = DR.Run.flow().catches, got = {};
  const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code }));
  const ok = (it) => it.kind === 'card' && !DR.Run.isTaken(it.uid) && (!sparse || (it.key && !it.privateId && (m.cardTypes[it.key].rare || (got[it.key] || 0) < 3)));
  for (let i = 0; i < 9000 && DR.Run.peek().running; i++) {
    const p = DR.Run.peek(), f = DR.Run.flow();
    if (f.catches - start >= want) return f;
    const t = items.find((it) => ok(it) && it.z > p.runnerZ - 1);
    const shut = (l, s) => items.some((w) => (w.kind === 'wall' || w.kind === 'fire') && w.lane === l && w.z > p.runnerZ - 0.3 && w.z - p.runnerZ < p.speed * s);
    if (shut(p.lane, 0.4)) { const o = [...Array(p.lanes).keys()].filter((l) => !shut(l, 0.4)).sort((a, b) => Math.abs(a - p.lane) - Math.abs(b - p.lane))[0]; if (o != null) key(o < p.lane ? 'ArrowLeft' : 'ArrowRight'); }
    else if (t && p.lane !== t.lane) { const n = p.lane + (p.lane < t.lane ? 1 : -1); if (!shut(n, 0.4)) key(p.lane < t.lane ? 'ArrowRight' : 'ArrowLeft'); }
    else if (t && (when === 'now' ? DR.Catch.isPerfect(t, p.runnerZ, p.speed, cfg) : DR.Catch.phase(t, p.runnerZ, p.speed, cfg) === 'active')) { key('Space'); if (t.key) got[t.key] = (got[t.key] || 0) + 1; }
    DR.Run.step(0.02);
  }
  return DR.Run.flow() || window.__runResult;
}, [when, want, sparse]);
// 레인을 물체가 있는 쪽으로 옮겨 일부러 부딪힌다
const crash = (page, kind) => page.evaluate((kind) => {
  const p0 = DR.Run.peek(), w = DR.Run.course().items.find((it) => it.kind === kind && it.z > p0.runnerZ + 12);
  const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
  const other = kind === 'wall' ? 'fire' : 'wall', items = DR.Run.course().items;
  while (DR.Run.peek().running && DR.Run.peek().runnerZ < w.z + 0.5) {
    const p = DR.Run.peek(), near = w.z - p.runnerZ < 5;
    const bad = items.some((o) => o !== w && (o.kind === 'wall' || o.kind === 'fire') && o.lane === p.lane && o.z > p.runnerZ && o.z - p.runnerZ < 5);
    if (near && p.lane !== w.lane) key(p.lane < w.lane ? 'ArrowRight' : 'ArrowLeft');
    else if (!near && bad) key(p.lane < p.lanes - 1 ? 'ArrowRight' : 'ArrowLeft');
    DR.Run.step(0.02);
  }
  return { ...DR.Run.flow(), other };
}, kind);
const passResults = async (page) => {
  for (let i = 0; i < 40; i++) {
    if (await page.locator('#screen-outro').isVisible()) return;
    await passCity(page);
    for (const id of ['#btn-cv-skip', '#btn-cv-next', '#btn-next']) if (await page.locator(id).isVisible()) { await page.locator(id).click(); break; }
    if (await page.locator('#btn-skip').isVisible()) await page.locator('#btn-skip').click();
    await page.waitForTimeout(80);
  }
  throw new Error('완료 화면까지 못 감');
};

// A. 단계·벽·불꽃·일찍 잡기
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, query: '?run=m1' });
  try {
    await pause(page);
    let f = await drive(page, 'early', 1);
    assert.deepEqual([f.n, f.catches, f.perfects], [0, 1, 0], '일찍 잡아도 담기고, 흐름만 그대로');
    assert.equal(await page.locator('.flow-pop').count(), 0);
    f = await drive(page, 'now', 3);
    assert.deepEqual([f.n, f.level], [3, 1]);
    assert.match(await page.locator('.flow-pop').innerText(), /딱! 3\s+길에 불이 켜졌다/);
    f = await drive(page, 'early', 1); assert.equal(f.n, 3, '일찍 잡아도 줄지 않는다');
    f = await drive(page, 'now', 3); assert.deepEqual([f.n, f.level], [6, 2]);
    const wall = await crash(page, 'wall');
    assert.deepEqual([wall.n, wall.level], [3, 1], '벽 = 한 단계만');
    f = await drive(page, 'now', 2); const fire = await crash(page, 'fire');
    assert.ok(f.n > 3 && fire.n === 0 && fire.level === 0, '불꽃 = 0');
    assert.ok(fire.best >= f.n);
    assert.deepEqual(errors, []);
    console.log('ok A 흐름');
  } finally { await browser.close(); }
}

// B. 테두리: 내 레인의 잡을 수 있는 카드에만, 좁아들다가 딱 맞는 때 금색 — 문구가 카드 이름표를 가리지 않는다(1280·390)
for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const { browser, page, errors } = await openGame({ viewport: vp, query: '?run=m4', hasTouch: vp.width < 600 });
  try {
    await pause(page);
    const seen = await page.evaluate(() => {
      const items = DR.Run.course().items, t = items.find((i) => i.kind === 'card'), key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code })), out = [];
      while (DR.Run.peek().runnerZ < t.z + 1.5) {
        const p = DR.Run.peek(); if (p.lane !== t.lane) key(p.lane < t.lane ? 'ArrowRight' : 'ArrowLeft');
        DR.Run.step(0.02);
        const on = [...document.querySelectorAll('.run-card.catch-active')].filter((e) => !e.hidden);
        if (on.length) out.push({ n: on.length, uid: on[0].dataset.uid, inset: parseFloat(getComputedStyle(on[0].querySelector('.catch-ring')).top), now: on[0].classList.contains('catch-now') });
      }
      return { out, uid: t.uid };
    });
    assert.ok(seen.out.length > 10 && seen.out.every((o) => o.n === 1 && o.uid === seen.uid));
    assert.ok(seen.out[0].inset <= -34 && seen.out.at(-1).inset >= -5, JSON.stringify([seen.out[0], seen.out.at(-1)]));
    assert.ok(!seen.out[0].now && seen.out.at(-1).now);
    let covered = 0, off = 0;
    for (let i = 0; i < 12; i++) {
      await drive(page, 'now', 1);
      const r = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect(), pop = document.querySelector('.flow-pop'); if (!pop) return { covered: 0, off: 0 };
        let covered = 0, off = 0;
        for (let k = 0; k < 12; k++) { DR.Run.step(0.05); const q = document.querySelector('.flow-pop'); if (!q) break; const a = box(q);
          if (a.left < 0 || a.right > innerWidth) off++;
          document.querySelectorAll('.run-card:not(.caught-flight)').forEach((c) => { if (c.hidden) return; const b = box(c.querySelector('.run-card-label')); if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top && +getComputedStyle(q).zIndex >= +getComputedStyle(c).zIndex) covered++; /* 카드가 위층이면 괜찮다 */ }); }
        return { covered, off };
      });
      covered += r.covered; off += r.off;
    }
    assert.deepEqual([covered, off], [0, 0], '문구가 이름표를 가리거나 화면 밖으로 나감 ' + vp.width);
    assert.deepEqual(errors, []);
    console.log('ok B 테두리·문구', vp.width);
  } finally { await browser.close(); }
}

// C. 기록 → 검수 한 줄 → 완료 요약 → 다른 코스로 다시 달리기 → 새 기록 · 새로고침 · 처음부터
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, query: '?start=m1' });
  try {
    await page.locator('#btn-skip').click(); await page.locator('#btn-run').click(); await pause(page);
    const c1 = await page.evaluate(() => JSON.stringify(DR.Run.course().items));
    await drive(page, 'early', 9, true); await drive(page, 'now', 99, true);
    await page.locator('#run-line').waitFor({ timeout: 10000 });
    const first = await page.locator('#run-line').innerText();
    assert.match(first, /딱 맞게 \d+%/); assert.match(first, /첫 기록/); assert.match(first, /AI가 잘 배웠는지는 가방에 든 사진이 정해/);
    const best1 = await page.evaluate(() => DR.Save.runOf('m1'));
    assert.ok(best1.plays === 1 && best1.best > 0 && best1.best < 100, JSON.stringify(best1));
    await page.screenshot({ path: shotPath('flow-inspect') });
    await page.locator('#btn-submit').click(); await page.locator('#btn-confirm').click();
    await passResults(page);
    assert.match(await page.locator('#outro-summary').innerText(), new RegExp('달리기 최고 기록: 딱 맞게 ' + best1.best + '%'));
    await page.screenshot({ path: shotPath('flow-outro') });
    await page.locator('#btn-replay').click();
    assert.ok(await page.locator('#screen-briefing').isVisible(), '도입 대화 없이 브리핑부터');
    assert.equal(await page.evaluate(() => DR.App.state.seed), 1201);
    await page.locator('#btn-run').click(); await pause(page);
    assert.notEqual(await page.evaluate(() => JSON.stringify(DR.Run.course().items)), c1, '코스가 바뀐다');
    await drive(page, 'now', 99, true);
    await page.locator('#run-line').waitFor({ timeout: 10000 });
    assert.match(await page.locator('#run-line').innerText(), /새 기록!/);
    assert.ok(await page.evaluate(() => DR.Save.records().m1.cleared), '전에 깬 기록은 남아 있다');
    await page.goto(page.url().split('?')[0]);
    const kept = await page.evaluate(() => DR.Save.runOf('m1'));
    assert.ok(kept.plays === 2 && kept.best > best1.best, JSON.stringify(kept));
    await page.evaluate(() => DR.Save.clear());
    assert.deepEqual(await page.evaluate(() => DR.Save.runOf('m1')), { best: null, plays: 0 });
    assert.deepEqual(errors, []);
    console.log('ok C 기록·다시 달리기', JSON.stringify([best1, kept]));
  } finally { await browser.close(); }
}

// D. 움직임 줄이기: 화각·고리·좁아드는 테두리 없이 금색 표시와 길 밝기만
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, query: '?run=m1' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload(); await pause(page);
    const fov0 = (await page.evaluate(() => DR.Run.flow())).fov, f = await drive(page, 'now', 6);
    assert.deepEqual([f.level, f.fov, f.view.rings], [2, fov0, 0]);
    assert.ok(f.view.edge > 0);
    assert.equal(await page.evaluate(() => { const r = document.querySelector('.catch-ring'); r.parentNode.classList.add('catch-active'); return getComputedStyle(r).display; }), 'none');
    assert.deepEqual(errors, []);
    console.log('ok D 움직임 줄이기');
  } finally { await browser.close(); }
}
