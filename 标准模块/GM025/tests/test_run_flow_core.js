'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const gm = require(path.join(__dirname, '..', 'standard', 'web', 'gm025_run_flow_core.js'));

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed += 1; }
  catch (e) { failures.push({ name: name, error: e && e.stack ? e.stack : String(e) }); }
}
function expectCode(code, fn) {
  assert.throws(fn, function (e) {
    return e instanceof gm.RunFlowError && e.code === code;
  }, 'expected RunFlowError code=' + code);
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }

test('RunState defaults and snapshot schema', function () {
  const r = new gm.RunState('run-1');
  assert.equal(r.run_id, 'run-1');
  assert.equal(r.mode, 'normal');
  assert.equal(r.seed, 0);
  assert.equal(r.version, 1);
  assert.equal(r.status, 'idle');
  assert.equal(r.depth, 0);
  assert.equal(r.branch, 0);
  assert.equal(r.level_id, '');
  assert.deepEqual(r.counters, {});
  assert.deepEqual(r.flags, {});
  assert.deepEqual(r.vars, {});
  assert.deepEqual(r.rules, []);
  assert.deepEqual(r.generated_levels, []);
  assert.equal(r.outcome, '');
  assert.equal(r.snapshot().schema, gm.RUN_SNAPSHOT_SCHEMA);
});

test('RunState invalid constructor fields', function () {
  const cases = [
    ['', {}], ['  ', {}], ['x', { mode: '' }], ['x', { seed: -1 }], ['x', { seed: 1.5 }],
    ['x', { seed: true }], ['x', { version: 0 }], ['x', { depth: -1 }], ['x', { branch: -1 }],
    ['x', { level_id: 3 }], ['x', { status: 'paused' }], ['x', { outcome: 3 }],
    ['x', { counters: { a: NaN } }], ['x', { flags: { a: 1 } }], ['x', { vars: { a: function () {} } }],
    ['x', { rules: [''] }], ['x', { nope: 1 }]
  ];
  cases.forEach(function (c) { expectCode('invalid_state', function () { return new gm.RunState(c[0], c[1]); }); });
});

test('RunState begin_run resets run data and marks start level', function () {
  const r = new gm.RunState('run-1', { mode: 'daily', seed: 7 });
  r.set_counter('gold', 99); r.set_flag('seen', true); r.set_var('hero', { a: 1 }); r.enable_rule('no_food');
  const snap = r.begin_run({ depth: 3, branch: 2 });
  assert.equal(r.status, 'running');
  assert.equal(r.depth, 3);
  assert.equal(r.branch, 2);
  assert.equal(r.level_id, '3:2');
  assert.deepEqual(r.generated_levels, ['3:2']);
  assert.deepEqual(r.counters, {}); assert.deepEqual(r.flags, {}); assert.deepEqual(r.vars, {});
  assert.deepEqual(r.rules, []); assert.equal(r.outcome, '');
  assert.equal(r.mode, 'daily'); assert.equal(r.seed, 7);
  assert.deepEqual(snap, r.snapshot());
});

test('RunState begin_run options and defaults', function () {
  const r = new gm.RunState('run-1');
  r.begin_run({ mode: 'custom', seed: 42, depth: 1, branch: 0, level_id: 'intro' });
  assert.deepEqual([r.mode, r.seed, r.depth, r.level_id], ['custom', 42, 1, 'intro']);
  assert.deepEqual(r.generated_levels, ['intro']);
  assert.equal(r.level_key(), '1:0');
  assert.equal(r.level_key(4, 1), '4:1');
});

test('RunState begin_run invalid options leave state untouched', function () {
  const r = new gm.RunState('run-1');
  r.begin_run({ depth: 1 });
  const before = r.snapshot();
  [{ depth: 0 }, { branch: -1 }, { seed: -2 }, { seed: 1.2 }, { mode: '' }, { level_id: '' }, { nope: 1 }, 'bad'].forEach(function (opts) {
    expectCode('invalid_opts', function () { r.begin_run(opts); });
    assert.deepEqual(r.snapshot(), before);
  });
});

test('RunState set_depth and generated level registry', function () {
  const r = new gm.RunState('run-1');
  r.begin_run();
  assert.equal(r.level_key(), '1:0');
  assert.equal(r.set_depth(2, undefined, undefined, true), '2:0');
  assert.equal(r.has_level_generated(2, 0), true);
  assert.equal(r.mark_level_generated(2, 0), false);
  assert.equal(r.mark_level_generated(2, 1), true);
  assert.equal(r.set_depth(2, 1, 'secret', true), 'secret');
  assert.deepEqual(r.generated_levels, ['1:0', '2:0', '2:1', 'secret']);
  assert.equal(r.set_depth(1, undefined, 'reenter'), 'reenter');
  assert.equal(r.has_level_generated(1, 0), true);
  expectCode('invalid_opts', function () { r.set_depth(0); });
  expectCode('invalid_opts', function () { r.set_depth(1, -1); });
  expectCode('invalid_opts', function () { r.set_depth(1, undefined, ''); });
  expectCode('invalid_opts', function () { r.set_depth(1, undefined, undefined, 1); });
  expectCode('invalid_opts', function () { r.mark_level_generated(0); });
  expectCode('invalid_opts', function () { r.mark_level_generated(1, -1); });
});

test('RunState counters set add get has', function () {
  const r = new gm.RunState('run-1');
  assert.equal(r.get_counter('gold'), 0);
  assert.equal(r.has_counter('gold'), false);
  assert.equal(r.add_counter('gold', 5), 5);
  assert.equal(r.set_counter('gold', 12.5), 12.5);
  assert.equal(r.add_counter('gold', -2.5), 10);
  assert.equal(r.get_counter('gold'), 10);
  assert.equal(r.get_counter('missing', 7), 7);
  assert.equal(r.has_counter('gold'), true);
  expectCode('invalid_name', function () { r.set_counter('', 1); });
  [Infinity, -Infinity, NaN, true, '3', null].forEach(function (bad) {
    expectCode('invalid_value', function () { r.add_counter('gold', bad); });
  });
  assert.equal(r.get_counter('gold'), 10);
});

test('RunState flags set get toggle validation', function () {
  const r = new gm.RunState('run-1');
  assert.equal(r.get_flag('boss_defeated'), false);
  assert.equal(r.get_flag('boss_defeated', true), true);
  assert.equal(r.set_flag('boss_defeated'), true);
  assert.equal(r.toggle_flag('boss_defeated'), false);
  assert.equal(r.toggle_flag('boss_defeated'), true);
  assert.equal(r.toggle_flag('fresh'), true);
  expectCode('invalid_value', function () { r.set_flag('x', 1); });
  expectCode('invalid_value', function () { r.get_flag('x', 1); });
  expectCode('invalid_name', function () { r.toggle_flag(''); });
});

test('RunState vars deep copy and JSON validation', function () {
  const r = new gm.RunState('run-1');
  const payload = { hero: { hp: 20, bag: ['sword', { n: 1 }] }, ok: true, nil: null };
  const returned = r.set_var('save', payload);
  payload.hero.hp = 0;
  assert.equal(r.get_var('save').hero.hp, 20);
  returned.hero.hp = 99;
  const got = r.get_var('save');
  assert.equal(got.hero.hp, 20);
  got.hero.bag.push('shield');
  assert.deepEqual(r.get_var('save').hero.bag, ['sword', { n: 1 }]);
  assert.equal(r.get_var('missing'), null);
  assert.equal(r.get_var('missing', 'd'), 'd');
  assert.equal(r.delete_var('save'), true);
  assert.equal(r.delete_var('save'), false);
  [function () {}, NaN, Infinity, new Date()].forEach(function (bad) {
    expectCode('invalid_value', function () { r.set_var('bad', bad); });
    assert.equal(r.get_var('bad'), null);
  });
  expectCode('invalid_name', function () { r.set_var('', 1); });
});

test('RunState rules enable disable idempotent', function () {
  const r = new gm.RunState('run-1');
  assert.equal(r.enable_rule('no_food'), true);
  assert.equal(r.enable_rule('no_food'), false);
  assert.equal(r.has_rule('no_food'), true);
  assert.equal(r.disable_rule('no_food'), true);
  assert.equal(r.disable_rule('no_food'), false);
  assert.equal(r.has_rule('no_food'), false);
  expectCode('invalid_name', function () { r.enable_rule(' '); });
});

test('RunState finish status and outcome validation', function () {
  const r = new gm.RunState('run-1');
  r.begin_run();
  const snap = r.finish('won', 'boss down');
  assert.equal(r.status, 'won'); assert.equal(r.outcome, 'boss down'); assert.equal(snap.status, 'won');
  r.finish('lost', 'hp=0');
  assert.equal(r.status, 'lost');
  expectCode('invalid_opts', function () { r.finish('running'); });
  expectCode('invalid_opts', function () { r.finish('won', 3); });
});

test('RunState snapshot roundtrip and isolation', function () {
  const r = new gm.RunState('run-9', { mode: 'daily', seed: 20261221 });
  r.begin_run({ depth: 2, branch: 1 });
  r.set_counter('gold', 44); r.set_flag('boss_defeated', true);
  r.set_var('hero', { class: 'rogue', hp: 12 }); r.enable_rule('no_food');
  r.mark_level_generated(2, 2); r.finish('lost', 'swarmed');
  const snap = r.snapshot();
  const before = clone(snap);
  const restored = gm.RunState.from_snapshot(snap);
  assert.deepEqual(restored.snapshot(), snap);
  restored.add_counter('gold', 100); restored.set_var('hero', { hp: 0 });
  assert.deepEqual(snap, before);
  assert.equal(r.get_counter('gold'), 44);
});

test('RunState bad snapshots rejected', function () {
  const r = new gm.RunState('run-1');
  r.begin_run();
  const good = r.snapshot();
  const bads = [];
  let b;
  b = clone(good); b.schema = 'nope'; bads.push(b);
  b = clone(good); delete b.seed; bads.push(b);
  b = clone(good); b.status = 'paused'; bads.push(b);
  b = clone(good); b.flags = { x: 'yes' }; bads.push(b);
  b = clone(good); b.rules = ['ok', 3]; bads.push(b);
  b = clone(good); b.branch = -1; bads.push(b);
  b = clone(good); b.counters = { gold: null }; bads.push(b);
  bads.forEach(function (bad) { expectCode('bad_snapshot', function () { gm.RunState.from_snapshot(bad); }); });
  expectCode('bad_snapshot', function () { gm.RunState.from_snapshot([1, 2]); });
  expectCode('bad_snapshot', function () { gm.RunState.from_snapshot(null); });
});

// ---- FlowController ----
test('FlowController default states transitions and queries', function () {
  const run = new gm.RunState('run-flow', { seed: 1234 });
  const f = new gm.FlowController(run);
  assert.equal(f.phase, 'title');
  assert.deepEqual(f.states(), ['title', 'setup', 'playing', 'interlude', 'result']);
  assert.equal(f.can('open_setup'), true);
  assert.equal(f.can('start_run'), true);
  assert.equal(f.can('continue_run'), true);
  assert.equal(f.can('enter_interlude'), false);
  assert.equal(f.can(''), false);
  assert.equal(f.next_phase('open_setup'), 'setup');
  assert.equal(f.next_phase('nope'), null);
  assert.equal(f.next_phase(''), null);
  assert.equal(Object.keys(f.transitions()).length, Object.keys(gm.DEFAULT_TRANSITIONS).length);
});

test('FlowController full flow, level changes and events', function () {
  const run = new gm.RunState('run-flow', { seed: 1234 });
  const f = new gm.FlowController(run);
  assert.equal(f.open_setup(), 'setup');
  assert.equal(f.cancel_setup(), 'title');
  assert.equal(f.open_setup(), 'setup');
  assert.equal(f.start_run({ mode: 'daily', seed: 99, depth: 1 }), 'playing');
  assert.equal(run.status, 'running'); assert.equal(run.mode, 'daily'); assert.equal(run.seed, 99);
  run.set_counter('gold', 10); run.set_flag('boss_defeated', false);
  run.set_var('hero', { class: 'mage' }); run.enable_rule('no_food');
  assert.equal(f.enter_interlude(), 'interlude');
  assert.equal(f.resume_playing(), 'playing');
  assert.equal(f.enter_interlude(), 'interlude');
  assert.equal(f.descend(), 'playing');
  assert.deepEqual([run.depth, run.branch, run.level_id], [2, 0, '2:0']);
  assert.equal(f.enter_level({ branch: 1, level_id: 'vault' }), 'playing');
  assert.deepEqual([run.depth, run.branch, run.level_id], [2, 1, 'vault']);
  assert.equal(f.descend({ branch: 3 }), 'playing');
  assert.deepEqual([run.depth, run.branch, run.level_id], [3, 3, '3:3']);
  assert.equal(f.ascend(), 'playing');
  assert.deepEqual([run.depth, run.branch, run.level_id], [2, 0, '2:0']);
  assert.equal(f.ascend({ branch: 1, record: false }), 'playing');
  assert.deepEqual([run.depth, run.branch, run.level_id], [1, 1, '1:1']);
  assert.equal(run.has_level_generated(2, 0), true);
  assert.ok(run.generated_levels.indexOf('vault') >= 0);
  assert.equal(run.has_level_generated(2, 1), false);
  assert.equal(f.win('boss down'), 'result');
  assert.equal(run.status, 'won'); assert.equal(run.outcome, 'boss down');
  assert.equal(f.return_title(), 'title');
  assert.equal(run.status, 'won'); assert.equal(run.depth, 1);
  assert.equal(f.start_run({ depth: 1 }), 'playing');
  assert.equal(run.status, 'running'); assert.deepEqual(run.counters, {});
  assert.deepEqual(run.generated_levels, ['1:0']);
  const events = f.drain_events();
  const types = events.map(function (e) { return e.type; });
  assert.equal(types.filter(function (t) { return t === 'flow_transition'; }).length, 15);
  assert.equal(types.filter(function (t) { return t === 'run_started'; }).length, 2);
  assert.equal(types.filter(function (t) { return t === 'level_changed'; }).length, 5);
  assert.equal(types.filter(function (t) { return t === 'run_finished'; }).length, 1);
  assert.deepEqual(f.drain_events(), []);
  const hist = f.history();
  assert.equal(hist.length, 15);
  assert.deepEqual(hist[0], { seq: 1, from: 'title', to: 'setup', action: 'open_setup' });
  assert.equal(hist[14].to, 'playing'); assert.equal(hist[14].action, 'start_run');
});

test('FlowController invalid transitions from title/setup/playing', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  ['enter_interlude', 'resume_playing', 'descend', 'ascend', 'enter_level', 'win', 'lose', 'abandon', 'cancel_setup', 'return_title'].forEach(function (action) {
    expectCode('invalid_transition', function () { f[action](); });
    assert.equal(f.phase, 'title');
  });
  f.open_setup();
  expectCode('invalid_transition', function () { f.open_setup(); });
  expectCode('invalid_transition', function () { f.return_title(); });
  f.start_run();
  expectCode('invalid_transition', function () { f.resume_playing(); });
  expectCode('invalid_transition', function () { f.open_setup(); });
  expectCode('invalid_transition', function () { f.cancel_setup(); });
  expectCode('invalid_transition', function () { f.go('nope'); });
  expectCode('invalid_transition', function () { f.go(''); });
  assert.equal(f.phase, 'playing');
});

test('FlowController ascend at depth 1 rejects with min_depth', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.start_run();
  expectCode('min_depth', function () { f.ascend(); });
  assert.equal(f.phase, 'playing'); assert.equal(run.depth, 1);
  f.enter_interlude();
  expectCode('min_depth', function () { f.ascend(); });
  assert.equal(f.phase, 'interlude'); assert.equal(run.depth, 1);
});

test('FlowController lock blocks transitions until unlock', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.open_setup(); f.start_run();
  f.lock();
  assert.equal(f.is_locked(), true);
  assert.equal(f.can('enter_interlude'), false);
  assert.equal(f.next_phase('enter_interlude'), 'interlude');
  ['enter_interlude', 'descend', 'win'].forEach(function (action) {
    expectCode('state_locked', function () { f[action](); });
  });
  expectCode('state_locked', function () { f.go('enter_interlude', { x: 1 }); });
  assert.equal(f.phase, 'playing');
  assert.equal(f.history()[f.history().length - 1].action, 'start_run');
  f.unlock();
  assert.equal(f.can('enter_interlude'), true);
  assert.equal(f.enter_interlude(), 'interlude');
});

test('FlowController start_run invalid option has no side effects', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  const beforeRun = run.snapshot();
  const beforeFlow = f.snapshot();
  [{ depth: 0 }, { seed: -1 }, { branch: -1 }, { mode: '' }, { level_id: '' }, { unknown: 1 }, 'x'].forEach(function (opts) {
    expectCode('invalid_opts', function () { f.start_run(opts); });
    assert.equal(f.phase, 'title');
    assert.deepEqual(run.snapshot(), beforeRun);
    assert.deepEqual(f.snapshot(), beforeFlow);
    assert.deepEqual(f.drain_events(), []);
  });
});

test('FlowController continue_run requires running state', function () {
  const run = new gm.RunState('run-flow', { seed: 1234 });
  const f = new gm.FlowController(run);
  expectCode('not_running', function () { f.continue_run(); });
  assert.equal(f.phase, 'title');
  run.begin_run({ depth: 2 });
  assert.equal(f.continue_run(), 'playing');
  const events = f.drain_events();
  assert.deepEqual(events.map(function (e) { return e.type; }), ['flow_transition', 'run_continued']);
  assert.equal(events[1].depth, 2); assert.equal(events[1].phase, 'playing');
});

test('FlowController finish variants, restart from result and title', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.start_run(); run.add_counter('gold', 5);
  assert.equal(f.abandon('quit'), 'result');
  assert.equal(run.status, 'abandoned'); assert.equal(run.outcome, 'quit');
  assert.equal(f.open_setup(), 'setup');
  f.start_run({ depth: 2 });
  assert.deepEqual(run.counters, {});
  f.lose('dead');
  assert.equal(run.status, 'lost');
  assert.equal(f.return_title(), 'title');
  f.start_run();
  assert.equal(run.depth, 1); assert.deepEqual(run.generated_levels, ['1:0']);
  assert.equal(f.win('done'), 'result');
  run.add_counter('gold', 9);
  assert.equal(f.start_run({ depth: 2, level_id: 'restart' }), 'playing');
  assert.deepEqual([run.depth, run.level_id], [2, 'restart']);
  assert.deepEqual(run.counters, {});
  assert.deepEqual(run.generated_levels, ['restart']);
  expectCode('invalid_opts', function () { f.win(123); });
  assert.equal(f.phase, 'playing'); assert.equal(run.status, 'running');
});

test('FlowController abandon from interlude', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.start_run(); f.enter_interlude();
  assert.equal(f.abandon('left'), 'result');
  assert.equal(run.status, 'abandoned');
  assert.equal(f.return_title(), 'title');
});

test('FlowController level-change invalid options leave state untouched', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.start_run({ depth: 2 });
  f.drain_events();
  const beforeRun = run.snapshot(); const beforeFlow = f.snapshot();
  [[f.descend, { branch: -1 }], [f.descend, { level_id: '' }], [f.descend, { record: 'yes' }],
   [f.enter_level, { unknown: 1 }], [f.ascend, 'bad']].forEach(function (pair) {
    expectCode('invalid_opts', function () { pair[0].call(f, pair[1]); });
    assert.deepEqual(run.snapshot(), beforeRun);
    assert.deepEqual(f.snapshot(), beforeFlow);
    assert.deepEqual(f.drain_events(), []);
  });
});

test('FlowController custom states, transitions and payload', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.register_state('boss');
  f.register_transition('playing', 'phase_boss', 'boss');
  f.register_transition('boss', 'end_boss', 'result');
  f.start_run(); f.drain_events();
  assert.equal(f.can('phase_boss'), true);
  assert.equal(f.go('phase_boss', { wave: 2, tags: ['a'] }), 'boss');
  const events = f.drain_events();
  assert.deepEqual(events[0].payload, { wave: 2, tags: ['a'] });
  expectCode('invalid_value', function () { f.go('end_boss', { bad: function () {} }); });
  assert.equal(f.phase, 'boss');
  assert.equal(f.history()[f.history().length - 1].action, 'phase_boss');
  assert.equal(f.go('end_boss'), 'result');
});

test('FlowController configuration errors', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  expectCode('duplicate_state', function () { f.register_state('boss2'); f.register_state('boss2'); });
  f.register_state('boss3'); f.register_transition('playing', 'b3', 'boss3');
  expectCode('duplicate_transition', function () { f.register_transition('playing', 'b3', 'boss3'); });
  expectCode('unknown_state', function () { f.register_transition('playing', 'x', 'missing'); });
  expectCode('invalid_flow', function () { f.register_state(''); });
  expectCode('invalid_flow', function () { f.register_transition('playing', '', 'boss3'); });
  expectCode('invalid_flow', function () { return new gm.FlowController('not-run'); });
  expectCode('invalid_flow', function () { return new gm.FlowController(run, 'nope'); });
});

test('FlowController snapshot restore and bad snapshots', function () {
  const run = new gm.RunState('run-flow');
  const f = new gm.FlowController(run);
  f.start_run(); f.lock();
  const snap = f.snapshot();
  assert.equal(snap.schema, gm.FLOW_SNAPSHOT_SCHEMA);
  assert.equal(snap.seq, 1); assert.equal(snap.locked, true);
  const restored = gm.FlowController.from_snapshot(run, snap);
  assert.deepEqual(restored.snapshot(), snap);
  assert.equal(restored.is_locked(), true);
  restored.unlock(); restored.enter_interlude();
  assert.equal(snap.seq, 1); assert.equal(snap.history.length, 1);
  f.drain_events(); f.restore(snap);
  assert.deepEqual(f.drain_events(), []);
  const target = new gm.FlowController(run);
  const bads = [];
  let b;
  b = clone(snap); b.schema = 'x'; bads.push(b);
  b = clone(snap); b.phase = 'nope'; bads.push(b);
  b = clone(snap); b.locked = 1; bads.push(b);
  b = clone(snap); b.seq = -1; bads.push(b);
  b = clone(snap); b.seq = 2; bads.push(b);
  b = clone(snap); b.history[0].seq = 2; bads.push(b);
  b = clone(snap); b.history[0].from = 'nope'; bads.push(b);
  b = clone(snap); b.history[0].to = 'setup'; bads.push(b);
  b = clone(snap); b.history[0].action = ''; bads.push(b);
  b = clone(snap); b.history = ['x']; bads.push(b);
  bads.forEach(function (bad) {
    expectCode('bad_snapshot', function () { target.restore(bad); });
    assert.deepEqual(target.snapshot(), { schema: gm.FLOW_SNAPSHOT_SCHEMA, phase: 'title', locked: false, seq: 0, history: [] });
  });
  expectCode('bad_snapshot', function () { target.restore('x'); });
});

// ---- TurnScheduler ----
test('TurnScheduler add defaults and invalid inputs', function () {
  const s = new gm.TurnScheduler();
  assert.equal(s.now, 0); assert.equal(s.turn_count, 0);
  assert.deepEqual(s.add('hero'), { id: 'hero', time: 0, priority: -100, seq: 1 });
  assert.deepEqual(s.add('fx', { time: 0, priority: 100 }), { id: 'fx', time: 0, priority: 100, seq: 2 });
  expectCode('duplicate_actor', function () { s.add('hero'); });
  ['', '  ', 3].forEach(function (aid) { expectCode('invalid_actor', function () { s.add(aid); }); });
  [{ time: -1 }, { time: '0' }, { priority: 1.5 }, { priority: true }, { x: 1 }, 'bad'].forEach(function (opts) {
    const aid = 'new-' + JSON.stringify(opts);
    expectCode('invalid_opts', function () { s.add(aid, opts); });
    assert.equal(s.has(aid), false);
  });
});

test('TurnScheduler ordering time priority seq and peek', function () {
  const s = new gm.TurnScheduler();
  s.add('slow', { time: 2, priority: 50 });
  s.add('low', { time: 1, priority: -20 });
  s.add('high', { time: 1, priority: 0 });
  s.add('tie1', { time: 0, priority: 10 });
  s.add('tie2', { time: 0, priority: 10 });
  assert.deepEqual(s.entries().map(function (a) { return a.id; }), ['tie1', 'tie2', 'high', 'low', 'slow']);
  assert.equal(s.peek().id, 'tie1');
  assert.equal(s.now, 0); assert.equal(s.turn_count, 0);
  const order = [];
  for (let i = 0; i < 5; i += 1) {
    const cur = s.next();
    order.push(cur.id);
    s.spend(cur.id, 10);
  }
  assert.deepEqual(order, ['tie1', 'tie2', 'high', 'low', 'slow']);
  assert.equal(s.turn_count, 5); assert.equal(s.now, 2);
  const nxt = s.next();
  assert.deepEqual([nxt.id, nxt.time, nxt.step], ['tie1', 10, 6]);
  assert.equal(new gm.TurnScheduler().next(), null);
  assert.equal(new gm.TurnScheduler().peek(), null);
});

test('TurnScheduler spend postpone set_time reset_time and errors', function () {
  const s = new gm.TurnScheduler();
  s.add('hero', { priority: 0 }); s.add('mob', { priority: -20 });
  const first = s.next();
  assert.deepEqual(first, { id: 'hero', time: 0, priority: 0, seq: 1, step: 1 });
  assert.equal(s.spend('hero', 1), 1);
  assert.equal(s.spend('hero', 0.5), 1.5);
  const second = s.next();
  assert.equal(second.id, 'mob'); assert.equal(s.now, 0);
  assert.equal(s.postpone('mob', 2), 2);
  assert.equal(s.postpone('mob', 1), 2);
  const third = s.next();
  assert.deepEqual([third.id, third.time, third.step], ['hero', 1.5, 3]);
  assert.equal(s.now, 1.5);
  assert.equal(s.postpone('hero', 3), 4.5);
  assert.equal(s.set_time('hero', 0.25), 0.25);
  assert.equal(s.reset_time('hero'), 0);
  [-1, 'x', true, NaN].forEach(function (bad) {
    expectCode('invalid_amount', function () { s.spend('hero', bad); });
    expectCode('invalid_amount', function () { s.postpone('hero', bad); });
  });
  expectCode('unknown_actor', function () { s.spend('ghost', 1); });
  expectCode('unknown_actor', function () { s.postpone('ghost', 1); });
  expectCode('unknown_actor', function () { s.set_time('ghost', 1); });
  expectCode('unknown_actor', function () { s.reset_time('ghost'); });
  expectCode('invalid_amount', function () { s.set_time('hero', -1); });
});

test('TurnScheduler remove get clear', function () {
  const s = new gm.TurnScheduler();
  s.add('a'); s.add('b', { priority: 5 });
  assert.equal(s.has('a'), true);
  assert.equal(s.get('a').id, 'a');
  expectCode('unknown_actor', function () { s.get('ghost'); });
  assert.equal(s.remove('a'), true);
  assert.equal(s.remove('a'), false);
  assert.equal(s.has('a'), false);
  s.next(); s.clear();
  assert.deepEqual(s.snapshot(), { schema: gm.TURN_SNAPSHOT_SCHEMA, now: 0, next_seq: 1, turn_count: 0, actors: [] });
  assert.equal(s.peek(), null);
  assert.equal(s.add('c').seq, 1);
});

test('TurnScheduler snapshot roundtrip and bad snapshots', function () {
  const s = new gm.TurnScheduler();
  s.add('hero', { priority: 0 }); s.add('fx', { priority: 100 }); s.add('slime', { priority: -20 });
  assert.equal(s.next().id, 'fx');
  s.postpone('fx', 2); s.spend('hero', 1); s.remove('slime');
  s.add('bat', { time: 0.5, priority: -10 });
  const snap = s.snapshot();
  assert.equal(snap.schema, gm.TURN_SNAPSHOT_SCHEMA);
  assert.equal(snap.next_seq, 5);
  assert.deepEqual(snap.actors.map(function (a) { return a.id; }), ['hero', 'fx', 'bat']);
  const restored = gm.TurnScheduler.from_snapshot(snap);
  assert.deepEqual(restored.snapshot(), snap);
  assert.equal(restored.next().id, 'bat');
  assert.equal(s.next().id, 'bat');
  assert.equal(restored.snapshot().now, s.snapshot().now);
  const target = new gm.TurnScheduler();
  const bads = [];
  let b;
  b = clone(snap); b.schema = 'x'; bads.push(b);
  b = clone(snap); b.now = -1; bads.push(b);
  b = clone(snap); b.next_seq = 0; bads.push(b);
  b = clone(snap); b.turn_count = -1; bads.push(b);
  b = clone(snap); b.actors = {}; bads.push(b);
  b = clone(snap); b.actors[0].id = ''; bads.push(b);
  b = clone(snap); b.actors[1].id = b.actors[0].id; bads.push(b);
  b = clone(snap); b.actors[0].time = -0.1; bads.push(b);
  b = clone(snap); b.actors[0].priority = 0.5; bads.push(b);
  b = clone(snap); b.actors[0].seq = 0; bads.push(b);
  b = clone(snap); b.actors[0].seq = 5; bads.push(b);
  b = clone(snap); b.actors[1].seq = b.actors[0].seq; bads.push(b);
  b = clone(snap); b.actors[0] = 'x'; bads.push(b);
  const before = target.snapshot();
  bads.forEach(function (bad) {
    expectCode('bad_snapshot', function () { target.restore(bad); });
    assert.deepEqual(target.snapshot(), before);
  });
  expectCode('bad_snapshot', function () { target.restore(null); });
  const empty = gm.TurnScheduler.from_snapshot({ schema: gm.TURN_SNAPSHOT_SCHEMA, now: 0, next_seq: 1, turn_count: 0, actors: [] });
  assert.deepEqual(empty.snapshot().actors, []);
});

test('Demo fixed scenario', function () {
  const d = gm.demo();
  assert.equal(d.version, gm.VERSION);
  assert.equal(d.phase, 'playing');
  assert.equal(d.run.depth, 2);
  assert.equal(d.run.counters.gold, 42);
  assert.deepEqual(d.run.rules, ['no_food']);
  assert.deepEqual(d.run.generated_levels, ['1:0', '2:0']);
  assert.deepEqual(d.turn_order.map(function (x) { return x.id; }), ['fx', 'hero', 'slime', 'hero']);
  assert.deepEqual(d.turn_order.map(function (x) { return x.step; }), [1, 2, 3, 4]);
  assert.equal(d.turns.now, 1);
  assert.equal(d.turns.turn_count, 4);
  assert.equal(d.events[0].type, 'flow_transition');
  assert.equal(d.events[d.events.length - 1].type, 'level_changed');
});

test('Integration save/restore across RunState FlowController TurnScheduler', function () {
  const run = new gm.RunState('run-save', { mode: 'daily', seed: 777 });
  const flow = new gm.FlowController(run);
  const sched = new gm.TurnScheduler();
  flow.open_setup(); flow.start_run({ depth: 1 });
  run.add_counter('gold', 20);
  flow.enter_interlude(); flow.descend();
  sched.add('hero', { priority: 0 }); sched.add('mob', { priority: -20 });
  sched.next(); sched.spend('hero', 1);
  const saved = { run: run.snapshot(), flow: flow.snapshot(), turns: sched.snapshot() };
  const run2 = gm.RunState.from_snapshot(saved.run);
  const flow2 = gm.FlowController.from_snapshot(run2, saved.flow);
  const sched2 = gm.TurnScheduler.from_snapshot(saved.turns);
  assert.equal(flow2.phase, 'playing');
  assert.equal(flow2.enter_interlude(), 'interlude');
  assert.equal(flow2.abandon('load-test'), 'result');
  assert.equal(sched2.next().id, 'mob');
  assert.equal(saved.run.depth, 2);
  assert.equal(saved.flow.phase, 'playing');
});

if (failures.length) {
  failures.forEach(function (f) { console.error('FAIL ' + f.name + '\n' + f.error + '\n'); });
  console.error('FAILED ' + failures.length + ', passed ' + passed);
  process.exit(1);
}
console.log('OK ' + passed + ' tests passed (GM025 JS core)');