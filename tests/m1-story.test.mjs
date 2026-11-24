// 1 임무 이야기 = 실제 실패 원인(플레이테스트 2026-11-24 P0): 장면별 학생 대사 · 이미 통과한 장면은 되풀이 안 함 · 개념 질문 = 첫 실패 조합
//   + 지켜야 할 것(판정 숫자·코스 배치)은 그대로 — 사용자 재현(달리며 보이는 카드를 앞에서부터 다 잡음 → 가방 30칸이 차서 뒷면 스마트폰 0장)을 코스로 다시 만든다
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cfg = require('../js/config.js');
require('../js/rng.js');
require('../js/josa.js');
require('../js/cards.js');
const Stream = require('../js/stream.js');
const { judge } = require('../js/judge.js');
const RL = require('../js/result-line.js');
const Save = require('../js/save.js');
const Privacy = require('../js/privacy.js');
const M = { m1: require('../missions/m1.js'), m2: require('../missions/m2.js'), m3: require('../missions/m3.js'), m4: require('../missions/m4.js') };
const m1 = M.m1;
const BAD = /[—%]|\p{Extended_Pictographic}/u;
const sceneOf = (id) => m1.scenes.find((s) => s.id === id);
const firstFailsOf = (r) => r.scenes.filter((s) => !s.pass).map((s) => ({ scene: s.id, title: sceneOf(s.id).title, kind: s.failKind, missing: s.missing.slice() }));
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('지켜야 할 숫자: bag 30 · 장면별 need 3 · counts · fakeLimit · 보충 6칸 · 보충 2번', () => {
  assert.equal(m1.bag, 30);
  for (const s of m1.scenes) for (const c of s.combos) assert.equal(c.need, 3, c.id);
  assert.deepEqual(m1.counts, { umbrella_open: 8, wallet_closed: 8, phone_front: 8, umbrella_folded: 5, wallet_open: 5, phone_back: 5 });
  assert.equal(cfg.fakeLimit, 2); assert.equal(cfg.supplementFreeSlots, 6); assert.equal(cfg.maxSupplements, 2);
  assert.equal(m1.hideShapes, true); assert.equal(m1.seed, 1101);
});

// 사용자 재현: 기본 시드 코스에서 카드를 앞에서부터 30장(가방이 찰 때까지) 다 잡는다
const course = Stream.build(m1, cfg, { seed: m1.seed });
const cards = course.items.filter((i) => i.kind === 'card').sort((a, b) => a.z - b.z);
const firstBag = cards.slice(0, 30).map((c, i) => ({ id: 'c' + i, key: c.key }));
const r1 = judge(m1, firstBag, cfg);
const ff = firstFailsOf(r1);

test('재현: 앞에서부터 30장 → 우산·지갑 통과, 스마트폰만 실패(뒷면 스마트폰 0장)', () => {
  assert.equal(firstBag.filter((c) => c.key === 'phone_back').length, 0);
  assert.deepEqual(r1.scenes.map((s) => [s.id, s.pass]), [['S1', true], ['S2', true], ['S3', false]]);
  assert.deepEqual(ff.map((f) => [f.scene, f.missing]), [['S3', ['S3_back']]]);
});

test('첫 결과: 장면마다 그 장면 대사 — 우산 장면 "제 우산이 떴어요!", 스마트폰 실패엔 우산 이야기 없음', () => {
  const lines = r1.scenes.map((r) => RL.sceneClient(m1, sceneOf(r.id), r, []));
  assert.deepEqual(lines[0], { lines: [{ who: 'student', text: '제 우산이 떴어요!' }], kept: null });
  assert.match(lines[1].lines[0].text, /지갑/); assert.doesNotMatch(lines[1].lines[0].text, /우산|스마트폰/);
  assert.match(lines[2].lines[0].text, /스마트폰/); assert.match(lines[2].lines[0].text, /안 떠요/);
  assert.doesNotMatch(lines[2].lines[0].text, /우산/);
  for (const l of lines) { assert.equal(l.lines.length, 1); assert.equal(l.lines[0].who, 'student'); assert.equal(l.kept, null); }
});

test('보충 뒤 다시 제출(뒷면 스마트폰 3장): 스마트폰 결과에 "우산 칸에 떠요" 없음, 우산은 대사 대신 "지난번 제출 때 이미"', () => {
  // 보충 준비에서 6칸 비움(펼친 우산 8 → 4, 닫힌 지갑 8 → 6) → 보충 달리기에서 뒷면 스마트폰 3장
  let drop = { umbrella_open: 4, wallet_closed: 2 };
  const kept = firstBag.filter((c) => (drop[c.key] > 0 ? (drop[c.key]--, false) : true));
  assert.equal(kept.length, 24);
  const bag2 = kept.concat([0, 1, 2].map((i) => ({ id: 's1_c' + i, key: 'phone_back' })));
  const r2 = judge(m1, bag2, cfg);
  assert.equal(r2.allPass, true);
  const before = r1.scenes.filter((s) => s.pass).map((s) => s.id); // app.js가 넘기는 passedBefore
  const s1 = RL.sceneClient(m1, sceneOf('S1'), r2.scenes[0], before), s3 = RL.sceneClient(m1, sceneOf('S3'), r2.scenes[2], before);
  assert.deepEqual(s1.lines, []); assert.equal(s1.kept, m1.story.sceneKept); assert.match(s1.kept, /지난번 제출 때 이미/);
  assert.equal(s3.kept, null); assert.equal(s3.lines.length, 1);
  assert.match(s3.lines[0].text, /스마트폰/); assert.doesNotMatch(s3.lines[0].text, /우산/);
  // 임무 전체 clientPass·clientFail(마지막 장면에 붙던 한 줄)은 1 임무에 없다
  assert.equal(m1.story.clientPass, undefined); assert.equal(m1.story.clientFail, undefined);
  const all = JSON.stringify([m1.story, m1.scenes]);
  assert.doesNotMatch(all, /우산 칸에 떠요/);
});

test('첫 제출에서 놓쳤던 장면이 다시 낸 판에서 통과하면 그때 그 장면 대사(우산이 늦게 떴으면 그때 "제 우산이 떴어요!")', () => {
  const r = { id: 'S1', pass: true }, f = { id: 'S1', pass: false };
  assert.equal(RL.sceneClient(m1, sceneOf('S1'), r, ['S2', 'S3']).lines[0].text, '제 우산이 떴어요!');
  assert.match(RL.sceneClient(m1, sceneOf('S1'), f, ['S1']).lines[0].text, /아직 목록에 없어요/, 'failing again after a pass → the fail line');
});

test('장면별 대사가 없는 임무(2~4)는 null → 화면은 예전처럼 마지막 장면에 임무 전체 반응', () => {
  for (const id of ['m2', 'm3', 'm4']) {
    const m = M[id];
    assert.equal(RL.sceneClient(m, m.scenes[0], { id: m.scenes[0].id, pass: true }, []), null, id);
    assert.ok(m.story.clientPass && m.story.clientFail, id + ' keeps clientPass/clientFail');
  }
});

test('개념 질문 = 첫 제출의 첫 실패 조합(뒷면 스마트폰) — 선택지 id·정답·피드백은 그대로', () => {
  const q = RL.conceptFor(m1, ff), base = m1.chapterEnd.concept;
  assert.equal(q.question, '뒷면 스마트폰 사진을 모으지 않으면, AI는 뒷면 스마트폰을 어떻게 할까?');
  assert.equal(q.combo, 'S3_back');
  assert.deepEqual(q.choices.map((c) => [c.id, !!c.correct, c.feedback]), base.choices.map((c) => [c.id, !!c.correct, c.feedback]));
  assert.match(q.choices.find((c) => c.id === 'c').text, /뒷면 스마트폰도/);
  assert.doesNotMatch(JSON.stringify(q.choices.map((c) => c.text)), /접힌/);
  for (const t of [q.question, ...q.choices.map((c) => c.text)]) { assert.ok(!BAD.test(t), t); assert.ok(t.length <= 90, t); }
});

test('개념 질문: 실패가 없으면 지금의 접힌 우산 문장, 옛 기록(missing 없음)은 그 장면의 드문 모습, 여러 장면이면 첫 장면', () => {
  assert.equal(RL.conceptFor(m1, []).question, m1.chapterEnd.concept.question);
  assert.equal(RL.conceptFor(m1, undefined).question, '접힌 우산 사진을 모으지 않으면, AI는 접힌 모습의 우산을 어떻게 할까?');
  assert.equal(RL.conceptFor(m1, []).choices, m1.chapterEnd.concept.choices);
  assert.equal(RL.conceptFor(m1, [{ scene: 'S3', title: '스마트폰', kind: 'inconvenience' }]).combo, 'S3_back', 'old record → rare shape');
  assert.equal(RL.conceptFor(m1, [{ scene: 'S2', missing: ['S2_open'] }, { scene: 'S3', missing: ['S3_back'] }]).question, '열린 지갑 사진을 모으지 않으면, AI는 열린 지갑을 어떻게 할까?');
  assert.equal(RL.conceptFor(m1, [{ scene: 'S1', missing: ['S1_folded'] }]).question, '접힌 우산 사진을 모으지 않으면, AI는 접힌 우산을 어떻게 할까?');
  assert.equal(RL.conceptFor(m1, [{ scene: 'S1', missing: [] }, { scene: 'S2', missing: ['S2_closed'] }]).combo, 'S2_closed', 'contamination-only scene skipped');
  // 다른 임무는 틀이 없어 그대로
  for (const id of ['m2', 'm3', 'm4']) assert.equal(RL.conceptFor(M[id], [{ scene: M[id].scenes[0].id, missing: [M[id].scenes[0].combos[0].id] }]).question, M[id].chapterEnd.concept.question, id);
});

test('모든 실패 조합으로 만든 질문이 짧고 조사가 맞다', () => {
  for (const s of m1.scenes) for (const c of s.combos) {
    const q = RL.conceptFor(m1, [{ scene: s.id, missing: [c.id] }]);
    assert.ok(q.question.length <= 90 && !BAD.test(q.question), q.question);
    assert.match(q.question, /사진을 모으지 않으면, AI는 .+(을|를) 어떻게 할까\?$/);
    assert.ok(q.question.startsWith(c.what), q.question);
  }
});

test('챕터 끝 1번 정답 = "거절한다"(이유는 피드백에), 문장 틀 "___을(를)"', () => {
  const refuse = m1.chapterEnd.choices.find((c) => c.id === 'refuse');
  assert.equal(refuse.text, '거절한다'); assert.equal(refuse.best, true);
  assert.match(refuse.feedback, /연락처는 물건을 돌려주려고 받은 거야/);
  assert.deepEqual(m1.chapterEnd.choices.map((c) => c.id), ['consent', 'refuse', 'erase']);
  assert.equal(m1.chapterEnd.frame, '이 AI를 위해 데이터를 모을 때 나는 ___을(를) 꼭 확인하겠다. 왜냐하면 ___.');
});

test('승인 보류 문구: 첫 줄에 남은 장 수 자리, 두 번째 보류 문구는 카드 테두리(어느 카드인지 말 안 함)', () => {
  assert.equal(Privacy.text(m1, 'blockUnhandled').replace('{n}', 2), '잠깐, 가리지 않은 개인정보 사진이 2장 있어.');
  assert.match(Privacy.text(m1, 'blockLookCard'), /테두리/);
  assert.doesNotMatch(Privacy.text(m1, 'blockLookCard'), /지갑|스마트폰|신분증|메시지/);
  assert.equal(m1.privacy.lookCards, true);
  for (const id of ['m2', 'm3', 'm4']) assert.ok(!M[id].privacy.lookCards, id + ' keeps the old ladder');
  assert.doesNotMatch(Privacy.text(M.m2, 'blockUnhandled'), /\{n\}/, 'm2 unchanged');
});

test('저장: passed(바로 앞 제출에서 통과한 장면)는 선택 필드 — 없으면 키도 없음, 옛 저장은 undefined', () => {
  const st = mem();
  Save.checkpoint('prep', { mission: 'm1', bag: [], supplements: 1, firstTry: false, passed: ['S1', 'S2'], firstFails: ff }, {}, st);
  assert.deepEqual(Save.load(st).passed, ['S1', 'S2']);
  assert.deepEqual(Save.load(st).firstFails, ff, 'firstFails keeps missing');
  Save.checkpoint('briefing', { mission: 'm1', bag: [] }, {}, st);
  assert.equal(Save.load(st).passed, undefined);
  assert.equal('passed' in JSON.parse(st.getItem(Save.KEY)), false, 'no key when absent');
  assert.equal(JSON.parse(st.getItem(Save.KEY)).v, 1);
});

test('도움말 문장과 개인정보 한 줄', () => {
  assert.equal(m1.help.judge, '브리핑에 나온 물건마다 비슷한 사진이 충분히 있어야 AI가 알아봐요.');
  assert.match(m1.help.privacy, /검수에서 카드를 눌러/); assert.match(m1.help.privacy, /\[가리기\]/);
});
