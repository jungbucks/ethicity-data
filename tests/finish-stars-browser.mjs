// 결승 축하 별(2026-11-26 사용자 결정 — 솟는 "도착" 표지판을 빼고 주인공 머리 위 별. run3d beginStars/updateStars, config.finish.stars)
// A) 1280·390 × 1 임무: 출발 땐 별 없음 → 결승선 통과('arrive') → 감속 동안 세 번 터짐(한 번에 count개) → 별은 주인공 머리 위(높이·좌우 범위)
//    → 지나온 게이트는 흐려짐 → 화면이 넘어가면 장면에 별 없음. 스크린샷(두 번째 터진 직후). 장면 어디에도 표지판('finish-banner') 없음
// B) HP 0: 별 없음  C) 움직임 줄이기: 터지지 않고 머리 위 별 셋이 가만히
import assert from 'node:assert/strict';
import { openGame, shotPath } from './browser.mjs';

const stepUntil = (page, src, max = 12000) => page.evaluate(([src, max]) => {
  const f = new Function('p', 's', src);
  for (let i = 0; i < max; i++) { if (f(DR.Run.peek(), DR.Run.stars())) return true; DR.Run.step(0.02); }
  return false;
}, [src, max]);
async function toRun(page) {
  await page.locator('#btn-skip').click();
  await page.locator('#btn-run').click();
  await page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 30000 });
  await page.evaluate(() => { DR.Run.setPaused(true); DR.Run.debugSetHp(99); });
}

for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const tag = 'm1-' + vp.width;
  const { browser, page, errors } = await openGame({ viewport: vp, query: '?start=m1' });
  try {
    await toRun(page);
    let s = await page.evaluate(() => DR.Run.stars());
    assert.deepEqual([s.shown, s.scene], [false, 0], tag + ' no stars at the start');
    assert.equal(await page.evaluate(() => typeof DR.FinishBanner), 'undefined', tag + ' banner module gone');
    assert.ok(await stepUntil(page, 'return !!p.finishing;'));
    assert.equal(await page.evaluate(() => DR.Run.peek().finishing), 'arrive');
    const cfg = await page.evaluate(() => DR.config.finish);
    const seen = [];
    for (let pop = 1; pop <= cfg.stars.at.length; pop++) {
      assert.ok(await stepUntil(page, `return s.pops >= ${pop};`, 200), tag + ' pop ' + pop);
      s = await page.evaluate(() => DR.Run.stars());
      seen.push(s.count);
      if (pop === 2) {
        await page.evaluate(() => { DR.Run.step(0.1); });
        s = await page.evaluate(() => DR.Run.stars());
        assert.ok(s.list.length >= cfg.stars.count, tag + ' stars up: ' + s.list.length);
        s.list.forEach((o) => {
          assert.ok(o.y > 1.9 && o.y < 5, tag + ' above the head: ' + JSON.stringify(o));
          assert.ok(Math.abs(o.dx) < 3 && Math.abs(o.dz) < 1e-6, tag + ' around the runner: ' + JSON.stringify(o));
          assert.ok(o.opacity > 0 && o.size > 0, tag + ' visible: ' + JSON.stringify(o));
        });
        await page.screenshot({ path: shotPath('finish-stars-' + tag) });
      }
    }
    assert.ok(seen[0] === cfg.stars.count && seen[1] > seen[0], tag + ' three separate pops: ' + seen);
    const stillSlow = await page.evaluate(() => document.getElementById('run-fade').hidden);
    assert.equal(stillSlow, true, tag + ' all three pops before the screen darkens');
    assert.ok(s.gate < 0.05, tag + ' passed gate faded: ' + s.gate);
    await page.evaluate(() => DR.Run.setPaused(false));
    await page.waitForFunction(() => DR.App.screen !== 'run' && DR.Run.stars() === null, null, { timeout: 30000 });
    assert.deepEqual(errors, []);
    console.log('ok', tag, 'pops', seen.join('/'));
  } finally { await browser.close(); }
}

// B) HP 0엔 별 없음
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, query: '?start=m1' });
  try {
    await toRun(page);
    await page.evaluate(() => DR.Run.debugSetHp(1));
    const fire = await page.evaluate(() => DR.App.course.items.find((i) => i.kind === 'fire'));
    await stepUntil(page, `return p.runnerZ > ${fire.z} - 10;`);
    await page.evaluate((lane) => {
      for (let n = 0; n < 3 && DR.Run.peek().lane !== lane; n++) { const c = DR.Run.peek().lane < lane ? 'ArrowRight' : 'ArrowLeft'; window.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c })); }
    }, fire.lane);
    await stepUntil(page, 'return !!p.finishing;');
    assert.equal(await page.evaluate(() => DR.Run.peek().finishing), 'knockout');
    const any = await page.evaluate(() => { let any = false; for (let i = 0; i < 80 && DR.Run.peek().running; i++) { const s = DR.Run.stars(); if (s.shown || s.scene) any = true; DR.Run.step(0.02); } return any; });
    assert.equal(any, false, 'no stars on knockout');
    assert.deepEqual(errors, []);
    console.log('ok knockout: no stars');
  } finally { await browser.close(); }
}

// C) 움직임 줄이기: 별 셋이 가만히(터지지 않음), 0.3초 페이드 그대로
{
  const { browser, page, errors } = await openGame({ viewport: { width: 1280, height: 800 }, query: '?start=m1' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await toRun(page);
    await stepUntil(page, 'return !!p.finishing;');
    const r = await page.evaluate(() => {
      const out = [];
      let n = 0;
      for (; n < 60 && DR.Run.peek().running; n++) { const s = DR.Run.stars(); out.push({ count: s.count, pops: s.pops, ys: s.list.map((o) => o.y).join() }); DR.Run.step(0.02); }
      return { out, n };
    });
    assert.ok(r.out.every((x) => x.count === 3 && x.pops === 0 && x.ys === r.out[0].ys), 'three still stars: ' + JSON.stringify(r.out[0]));
    assert.ok(r.n >= 14 && r.n <= 17, 'still about 0.3s: ' + r.n);
    assert.deepEqual(errors, []);
    console.log('ok reduced motion: still stars, steps', r.n);
  } finally { await browser.close(); }
}
console.log('PASS finish-stars');
