// 불꽃 그림 = 데이터 글리치 불(assets/fx/fire-glitch.js, 2026-11-26): 그림 텍스처로 올라가는지 + 스크린샷(1280·390, 플래그 없는 file://도)
import assert from 'node:assert/strict';
import { openGame, shotPath } from './browser.mjs';

const stepUntil = (page, src, max = 12000) => page.evaluate(([src, max]) => {
  const f = new Function('p', 'items', src);
  for (let i = 0; i < max; i++) { if (f(DR.Run.peek(), DR.App.course.items)) return true; DR.Run.step(0.02); }
  return false;
}, [src, max]);

for (const o of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 1280, height: 800, bare: true }]) {
  const tag = o.width + (o.bare ? '-bare' : '');
  const { browser, page, errors } = await openGame({ viewport: { width: o.width, height: o.height }, query: '?start=m1', bare: !!o.bare });
  try {
    await page.locator('#btn-skip').click();
    await page.locator('#btn-run').click();
    await page.waitForFunction(() => DR.Run.peek().running, null, { timeout: 30000 });
    await page.evaluate(() => { DR.Run.setPaused(true); DR.Run.debugSetHp(99); });
    assert.equal(await page.evaluate(() => typeof DR.fireArt.src), 'string');
    assert.ok(await stepUntil(page, `const f = items.find(i => i.kind==='fire' && i.z - p.runnerZ > 9 && i.z - p.runnerZ < 12); if (f) { window.__fire = f; return true; } return false;`), tag + ' a fire ahead');
    const info = await page.evaluate(() => DR.Run.fireArt());
    assert.equal(info.image, true, tag + ' fire sprite uses the picture: ' + JSON.stringify(info));
    assert.ok(info.fires >= 1 && info.textures === 1, tag + ' one shared texture: ' + JSON.stringify(info));
    await page.evaluate(() => DR.Run.step(0.001));
    await page.screenshot({ path: shotPath('fire-art-' + tag) });
    assert.deepEqual(errors, []);
    console.log('ok', tag, JSON.stringify(info));
  } finally { await browser.close(); }
}
console.log('PASS fire-art');
