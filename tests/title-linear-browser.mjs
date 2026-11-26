// 타이틀 = 임무 고르기 없이 [시작하기] → 연습(튜토리얼)부터(2026-11-26 사용자 결정). 임무 고르기는 ?pick=1에서만
import assert from 'node:assert/strict';
import { openGame, shotPath } from './browser.mjs';

for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const { browser, page, errors } = await openGame({ viewport: vp, noPick: true });
  try {
    await page.locator('#btn-start').waitFor({ state: 'visible', timeout: 30000 });
    const t = await page.evaluate(() => ({ hidden: document.getElementById('title-missions').hidden, shown: getComputedStyle(document.getElementById('title-missions')).display,
      cards: document.querySelectorAll('.mission-card').length, wide: document.documentElement.scrollWidth > innerWidth }));
    assert.deepEqual([t.hidden, t.shown, t.cards, t.wide], [true, 'none', 0, false], vp.width + ' no mission pick: ' + JSON.stringify(t));
    await page.screenshot({ path: shotPath('title-linear-' + vp.width) });
    await page.locator('#btn-start').click();
    await page.waitForFunction(() => DR.App.screen !== 'title', null, { timeout: 30000 });
    const st = await page.evaluate(() => ({ screen: DR.App.screen, mission: DR.App.state && DR.App.state.mission, practice: !!(DR.App.state && DR.App.state.practice) }));
    assert.ok(st.mission === 'tutorial' || st.mission == null, vp.width + ' starts with the tutorial, not a mission: ' + JSON.stringify(st));
    assert.ok(!/^m[1-4]$/.test(String(st.mission)), JSON.stringify(st));
    assert.deepEqual(errors, []);
    console.log('ok', vp.width, JSON.stringify(st));
  } finally { await browser.close(); }
}
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, noPick: true, query: '?pick=1' });
  try {
    await page.locator('#btn-m1').waitFor({ state: 'visible', timeout: 30000 });
    assert.ok(await page.locator('#btn-practice').isVisible() && await page.locator('#btn-m4').isVisible(), '?pick=1 shows the review cards');
    assert.deepEqual(errors, []);
    console.log('ok ?pick=1');
  } finally { await browser.close(); }
}
console.log('PASS title-linear');
