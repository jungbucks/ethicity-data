// 브라우저 테스트 공용: msedge 헤드리스로 data/index.html을 file://로 연다(팀원이 더블클릭으로 여는 것과 같은 조건).
// PLAYWRIGHT_MODULE=D:/Works/token_economy/node_modules/playwright
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
export const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const shotPath = (name) => path.join(DATA_DIR, 'tests', `_shot-${name}.png`);

export async function openGame(opts = {}) {
  // opts.bare = 더블클릭과 같은 조건(--allow-file-access-from-files 없음) — 기본 실행 조건 검사(bare-browser)가 쓴다
  const browser = opts.browser || await chromium.launch({
    channel: 'msedge', headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'].concat(opts.bare ? [] : ['--allow-file-access-from-files'])
  });
  const page = await browser.newPage({ viewport: opts.viewport || { width: 1366, height: 900 }, hasTouch: !!opts.hasTouch });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 파일이 없을 때 콘솔의 'Failed to load resource'는 주소가 없어 대신 requestfailed로 어느 파일인지 남긴다.
  // 빠진 파일은 오류(도시 복구 그림 assets/city/city-0..5.webp도 이제 있어야 한다 — 2026-11-08, 대체 화면은 city-browser가 없는 이름으로 확인)
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('requestfailed', (r) => { errors.push('missing file: ' + r.url()); });
  // 자동 일시정지(창 포커스 잃음)는 끈다 — 테스트가 페이지를 여러 개 열면 포커스가 옮겨 달리기가 멈춰 버림. 일시정지 자체는 flow-browser가 키·버튼으로 확인
  if (!opts.autoPause) await page.addInitScript(() => { window.__DR_NO_AUTOPAUSE = true; });
  // 시작 화면을 떠나는 0.55초 전환은 테스트에서 건너뛴다(전환 자체는 title-browser가 titleFx로 확인)
  if (!opts.noPick) await page.addInitScript(() => { window.__DR_PICK = true; }); // 임무 고르기는 이제 검토용(?pick=1)으로만 보인다 — 기존 테스트는 켠 채로, 학생 화면은 noPick
  if (!opts.titleFx) await page.addInitScript(() => { window.__DR_FAST_TITLE = true; });
  await page.goto(pathToFileURL(path.join(DATA_DIR, 'index.html')).href + (opts.query || ''));
  return { browser, page, errors };
}
// 2026-11-14: 화면 글자가 게임이 실은 웹 글꼴 Pretendard(css/pretendard.css)로 그려졌나 — PC에 깔린 Pretendard·맑은 고딕이 아니라.
// 그려진 글자의 실제 글꼴을 브라우저(CDP getPlatformFontsForNode)에 묻는다: 가장 많은 글자를 그린 글꼴이 'Pretendard'이고 웹 글꼴(isCustomFont)이어야.
// document.fonts.check('16px Pretendard')는 쓰지 않는다 — 웹 글꼴이 없어도 true(정의된 face가 없으면 '쓸 수 있음'으로 셈).
export async function webFont(page, sels) {
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const out = [];
    for (const sel of sels) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      const { fonts } = nodeId ? await cdp.send('CSS.getPlatformFontsForNode', { nodeId }) : { fonts: [] };
      const main = fonts.slice().sort((a, b) => b.glyphCount - a.glyphCount)[0];
      const weight = await page.evaluate((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).fontWeight : null; }, sel);
      out.push({ sel, weight, font: main ? (main.postScriptName || main.familyName) + (main.isCustomFont ? ' (웹 글꼴)' : ' (PC 글꼴)') : null, web: !!main && /^Pretendard( |$)/.test(main.familyName) && main.isCustomFont });
    }
    const faces = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === 'Pretendard' && f.status === 'loaded').map((f) => f.weight));
    return { ok: out.every((x) => x.web) && faces.includes('400'), faces, out };
  } finally { await cdp.detach(); }
}
// 첫 시험 검수 → 시연 → 합격 버튼까지. 이름표 틀린 카드를 안 가져왔으면 연습 카드가 나오고, 고쳐야 넘어간다
export async function passExam(page) {
  await page.locator('#btn-submit').click();
  if (await page.locator('#btn-fix').count()) {
    await page.locator('#btn-fix').click();
    const wrong = await page.evaluate(() => { const m = DR.Missions.tutorial, st = DR.App.state, list = st.bag.concat(st.drill ? [st.drill] : []); return list.filter((c) => DR.Cards.isMislabeled(m, c)).map((c) => ({ id: c.id, truth: DR.Cards.truthKey(m, c) })); });
    for (const c of wrong) { await page.locator(`.exam-card[data-id="${c.id}"]`).click(); await page.locator('#btn-label-' + c.truth).click(); }
    await page.locator('#btn-submit').click();
  }
  await page.locator('#btn-next').click();
}
// 챕터 끝(1~4 임무, 2026-11-08)이 떠 있으면 첫 답들로 지나간다 — 내용은 chapter-browser가 따로 본다
export async function passChapter(page) {
  if (!(await page.locator('#screen-chapter').isVisible())) return false;
  await page.locator('.ch-choice').first().click(); await page.locator('#btn-ch-next').click();
  await page.locator('.ch-concept').first().click(); await page.locator('#btn-ch-next').click();
  await page.locator('#btn-ch-done').click();
  return true;
}
// 도시 복구 화면(깬 직후, 칸이 늘었을 때만)이 떠 있으면 [계속] — 임무 끝 흐름을 지나는 테스트가 쓴다. 1~3 임무는 그 앞의 챕터 끝도 지나간다
export async function passCity(page) {
  await passChapter(page);
  if (await page.locator('#screen-city').isVisible()) await page.locator('#btn-city-next').click();
}
// 보충 준비의 카드 전체 그리드는 접혀 있다(플레이테스트 13) — 그 그리드를 누르는 테스트는 먼저 펼친다
export async function openPrepAll(page) {
  const b = page.locator('#btn-prep-all');
  await b.waitFor({ state: 'visible', timeout: 10000 });
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
}
