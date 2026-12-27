// 흐름(딱 맞게 잡기) 규칙 · 달리기 기록 · 다시 할 때 코스(2026-12-27) — js/flow.js, js/save.js runs, mission.seeds
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cfg = require('../js/config.js');
require('../js/rng.js');
const Flow = require('../js/flow.js'), Save = require('../js/save.js'), Catch = require('../js/catch.js');
const { build, canDodge, rareGapSec } = require('../js/stream.js');
const { judge } = require('../js/judge.js');
const M = Object.fromEntries(['m1', 'm2', 'm3', 'm4'].map((id) => [id, require(`../missions/${id}.js`)]));
const steps = cfg.flow.steps;
const mem = () => { const o = {}; return { getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; }, o }; };

test('단계: 3·6·10에서 한 단계씩, 3단계가 끝', () => {
  assert.deepEqual([0, 2, 3, 5, 6, 9, 10, 30].map((n) => Flow.level(n, steps)), [0, 0, 1, 1, 2, 2, 3, 3]);
});
test('벽 = 한 단계 아래의 시작으로(꺼뜨리지 않음), 불꽃 = 0', () => {
  assert.deepEqual([0, 2, 4, 6, 9, 10, 25].map((n) => Flow.wall(n, steps)), [0, 0, 0, 3, 3, 6, 6]);
  for (let n = 0; n < 30; n++) assert.equal(Flow.level(Flow.wall(n, steps), steps), Math.max(0, Flow.level(n, steps) - 1));
  assert.equal(Flow.fire(), 0);
});
test('기록 = 비율이라 많이 담는다고 좋아지지 않는다', () => {
  const few = Flow.result({ perfects: 12, catches: 18 }, null, 10, true), many = Flow.result({ perfects: 15, catches: 30 }, null, 10, true);
  assert.equal(few.pct, 67); assert.equal(many.pct, 50); assert.ok(few.best > many.best);
});
test('첫 기록 · 새 기록 · 그대로 · 너무 적게 잡음 · 보충/연습', () => {
  const r = (p, c, best, counted = true) => Flow.result({ perfects: p, catches: c }, best, 10, counted);
  assert.deepEqual([r(5, 10, null).first, r(5, 10, null).isNew, r(5, 10, null).best], [true, false, 50]);
  assert.deepEqual([r(7, 10, 50).isNew, r(7, 10, 50).best], [true, 70]);
  assert.deepEqual([r(5, 10, 50).isNew, r(4, 10, 50).best], [false, 50]);
  assert.deepEqual([r(3, 3, 50).recorded, r(3, 3, 50).best], [false, 50], '3장만 잡고 100%는 기록이 아니다');
  assert.deepEqual([r(9, 10, null, false).recorded, r(9, 10, null, false).best], [false, null]);
  assert.equal(Flow.result({ perfects: 0, catches: 0 }, null, 10, true).pct, 0);
});
test('딱 맞게 = 닿기 0.18초 전 ~ 닿은 뒤 0.12초, 늘 잡을 수 있는 구간 안', () => {
  const at = (sec) => Catch.isPerfect({ z: sec * 16 }, 0, 16, cfg);
  assert.deepEqual([0.25, 0.17, 0, -0.11, -0.13].map(at), [false, true, true, true, false]);
  assert.ok(cfg.perfectWindow.late <= cfg.catchLate && cfg.perfectWindow.early < cfg.catchLead);
});

test('저장: 기록은 체크포인트·임무 끝·합격에도 남고, 처음부터에서 지워진다. 안 달렸으면 저장에 자리도 없다', () => {
  const st = mem(), state = { mission: 'm1', bag: [], seed: 1101 };
  Save.checkpoint('briefing', state, {}, st);
  assert.ok(!('runs' in JSON.parse(st.o[Save.KEY])));
  assert.deepEqual(Save.runOf('m1', st), { best: null, plays: 0 });
  Save.setRun('m1', { plays: 1, best: 64 }, st);
  Save.checkpoint('inspect', state, {}, st); Save.finish(st); Save.setRecord('m1', { cleared: true }, st); Save.passTutorial(st);
  Save.checkpoint('briefing', { mission: 'tutorial', bag: [] }, {}, st); Save.passTutorial(st);
  assert.deepEqual(Save.runOf('m1', st), { best: 64, plays: 1 });
  Save.clear(st);
  assert.deepEqual(Save.runOf('m1', st), { best: null, plays: 0 });
});
test('저장: 깨진 값은 없는 것으로', () => {
  const st = mem();
  for (const bad of ['x', { m1: 3 }, { m1: { best: 'a', plays: -1 } }, null]) {
    st.setItem(Save.KEY, JSON.stringify({ v: 1, mission: null, runs: bad }));
    assert.deepEqual(Save.runOf('m1', st), { best: null, plays: 0 });
    assert.equal(Save.setRun('m1', { plays: 1, best: 10 }, st), true);
    assert.deepEqual(Save.runOf('m1', st), { best: 10, plays: 1 });
  }
});

test('코스: 첫 판은 정해진 번호, 다시 하면 모두 다른 코스로 돌아간다', () => {
  for (const m of Object.values(M)) {
    assert.equal(Flow.seedFor(m, 0), m.seed);
    const all = Array.from({ length: m.seeds.length + 1 }, (_, i) => Flow.seedFor(m, i));
    assert.equal(new Set(all.map((s) => JSON.stringify(build(m, cfg, { seed: s }).items))).size, all.length, m.id);
    assert.equal(Flow.seedFor(m, all.length), m.seed);
  }
  assert.equal(Flow.seedFor({ seed: 7 }, 5), 7, '번호 목록이 없으면(첫 시험) 늘 같은 코스');
});
test('코스: 다시 할 때의 번호마다 필요한 카드를 앞에서부터 골라 담아 한 번에 깰 수 있다', () => {
  for (const m of Object.values(M)) for (const seed of [m.seed, ...m.seeds]) {
    const n = {}, bag = [];
    for (const it of build(m, cfg, { seed }).items) {
      if (it.kind !== 'card' || !it.key || it.privateId) continue;
      const cap = m.cardTypes[it.key].rare ? 4 : 3;
      if ((n[it.key] = (n[it.key] || 0) + 1) <= cap && bag.length < m.bag) bag.push({ id: it.uid, key: it.key });
    }
    assert.ok(judge(m, bag, cfg).allPass, `${m.id} seed ${seed}`);
  }
});
test('임무 완료 저장이 달리기 기록을 지우지 않는다 · 저장이 막혀도 탭에 남았다가 다시 저장된다', () => {
  const st = mem(), end = { mission: 'm1', step: 0, city: null, peer: 'none', compare: null };
  Save.setRun('m1', { plays: 1, best: 64 }, st);
  assert.ok(Save.completeMission({ cleared: true }, end, st));
  assert.deepEqual(Save.runOf('m1', st), { best: 64, plays: 1 });
  const set = st.setItem; st.setItem = () => { throw Error('막힘'); };
  assert.equal(Save.setRun('m1', { plays: 2, best: 80 }, st), false);
  assert.deepEqual(Save.runOf('m1', st), { best: 80, plays: 2 });
  st.setItem = set; assert.ok(Save.endingDone(st));
  assert.deepEqual(JSON.parse(st.o[Save.KEY]).runs, { m1: { plays: 2, best: 80 } });
});
