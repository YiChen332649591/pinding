/* GM001 经典 JS 核心自测（Node） */
'use strict';

var path = require('path');
var Core = require(path.join(__dirname, '..', 'standard', 'web', 'gm001_save_core.js'));

var passed = 0;
var failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed += 1;
    console.log('ok ' + passed + ' - ' + name);
  } else {
    failed += 1;
    console.log('not ok ' + (passed + failed) + ' - ' + name + (detail !== undefined ? ' :: ' + detail : ''));
  }
}

function boomStorage(where) {
  var base = Core.createMemoryStorage();
  return {
    getItem: function (k) {
      if (where === 'read') throw new Error('read boom');
      return base.getItem(k);
    },
    setItem: function (k, v) {
      if (where === 'write') throw new Error('write boom');
      return base.setItem(k, v);
    },
    removeItem: function (k) {
      if (where === 'write') throw new Error('write boom');
      return base.removeItem(k);
    },
    key: function (i) { return base.key(i); },
    get length() { return base.length; }
  };
}

(function () {
  check('01 常量与导出', Core.MODULE_CODE === 'GM001' && Core.MODULE_ID === 'generic:save-core' &&
    Core.PROVIDES.indexOf('save.state') >= 0 && typeof Core.createSaveStore === 'function' &&
    typeof Core.createMemoryStorage === 'function');
})();

(function () {
  var store = Core.createSaveStore({
    defaults: function () { return { meta: {}, best_score: 0 }; },
    storage: Core.createMemoryStorage()
  });
  var r = store.load();
  check('02 缺档回默认值副本 not_found', r.ok === false && r.error === 'not_found' && r.data.best_score === 0 && r.data.meta && Object.keys(r.data.meta).length === 0);
  r.data.best_score = 99;
  check('03 每次默认值深拷贝隔离', store.load().data.best_score === 0);
})();

(function () {
  var now = 12345;
  var store = Core.createSaveStore({
    defaults: function () { return { meta: {}, best_score: 0 }; },
    storage: Core.createMemoryStorage(),
    now: function () { return now; }
  });
  var sr = store.save({ meta: { level: 2 }, best_score: 8 });
  var lr = store.load();
  check('04 保存补 version / updated_at 并可回读', sr.ok === true && lr.ok === true && lr.data.version === 1 && lr.data.updated_at === 12345 && lr.data.best_score === 8);

  var store2 = Core.createSaveStore({ key: 'k', version: 3, storage: Core.createMemoryStorage(), now: function () { return 88; } });
  store2.save({ v: 2, timestamp: 77, x: 1 });
  var r2 = store2.load();
  check('05 保留旧版 v / timestamp，仅补 updated_at', r2.ok === true && r2.data.v === 2 && r2.data.version === undefined && r2.data.timestamp === 77 && r2.data.updated_at === 88);
})();

(function () {
  var store = Core.createSaveStore({ storage: Core.createMemoryStorage() });
  check('06 非法 data 返回 invalid_data',
    store.save(null).error === 'invalid_data' && store.save([]).error === 'invalid_data' &&
    store.save('x').error === 'invalid_data' && store.save(3).error === 'invalid_data');
  var circ = {};
  circ.self = circ;
  check('07 不可序列化返回 not_serializable', store.save(circ).error === 'not_serializable');
})();

(function () {
  var storage = Core.createMemoryStorage({ k: '{bad' });
  var store = Core.createSaveStore({ key: 'k', storage: storage, defaults: function () { return { a: 1 }; } });
  check('08 损坏 JSON 返回 corrupt 且回默认值', store.load().ok === false && store.load().error === 'corrupt' && store.load().data.a === 1);
  storage.setItem('k', '[1,2]');
  check('09 非对象 JSON 返回 corrupt', store.load().error === 'corrupt');

  storage.setItem('k', JSON.stringify({ gold: 1 }));
  var validated = Core.createSaveStore({
    key: 'k', storage: storage, defaults: function () { return { gold: 5 }; },
    validate: function (d, b) { d.gold = 99; return d; }
  });
  var vr = validated.load();
  check('10 validate 可清洗数据并收到默认值副本', vr.ok === true && vr.data.gold === 99 && vr.data.version === undefined);

  var badValidate = Core.createSaveStore({
    key: 'k', storage: storage, defaults: function () { return { gold: 5 }; },
    validate: function () { throw new Error('oops'); }
  });
  check('11 validate 抛错返回 corrupt + 默认值', badValidate.load().error === 'corrupt' && badValidate.load().data.gold === 5);

  var nonObjValidate = Core.createSaveStore({
    key: 'k', storage: storage, defaults: function () { return { gold: 5 }; },
    validate: function () { return 'oops'; }
  });
  check('12 validate 返回非对象时回退默认值', nonObjValidate.load().ok === true && nonObjValidate.load().data.gold === 5);

  var throwDefaults = Core.createSaveStore({ storage: Core.createMemoryStorage(), defaults: function () { throw new Error('x'); } });
  var arrayDefaults = Core.createSaveStore({ storage: Core.createMemoryStorage(), defaults: function () { return [1]; } });
  check('13 defaults 抛错或非对象时回退空对象', Object.keys(throwDefaults.load().data).length === 0 && Object.keys(arrayDefaults.load().data).length === 0);
})();

(function () {
  var rStore = Core.createSaveStore({ key: 'k', storage: boomStorage('read') });
  var wStore = Core.createSaveStore({ key: 'k', storage: boomStorage('write') });
  check('14 读失败 / 写失败返回错误码不抛异常',
    rStore.load().error === 'read_failed' && rStore.listSlots().error === 'read_failed' &&
    wStore.save({ a: 1 }).error === 'write_failed' && wStore.clear().error === 'write_failed');
})();

(function () {
  var store = Core.createSaveStore({ key: 'g', slotMode: 'multi', storage: Core.createMemoryStorage() });
  check('15 多槽缺 slot 返回 bad_slot', store.load().error === 'bad_slot' && store.save({ a: 1 }).error === 'bad_slot' && store.clear().error === 'bad_slot');

  var now = 1000;
  var multi = Core.createSaveStore({ key: 'g', slotMode: 'multi', storage: Core.createMemoryStorage(), now: function () { return now; } });
  multi.save({ a: 1 }, 'old');
  now = 2000;
  multi.save({ a: 2 }, 'new');
  var list = multi.listSlots();
  check('16 多槽保存 / 读取 / 清空 / 列表排序',
    multi.load('old').data.a === 1 && multi.load('new').data.a === 2 &&
    list.ok === true && list.slots.map(function (s) { return s.slot; }).join(',') === 'new,old' &&
    list.slots[0].saved_at === 2000 && multi.clear('old').ok === true && multi.load('old').error === 'not_found');
})();

(function () {
  var now = 1000;
  var store = Core.createSaveStore({ key: 'k', storage: Core.createMemoryStorage(), now: function () { return now; } });
  store.save({ x: 1 });
  var r = store.listSlots();
  check('17 单槽 listSlots 返回 default 描述',
    r.ok === true && r.slots.length === 1 && r.slots[0].slot === 'default' &&
    r.slots[0].saved_at === 1000 && r.slots[0].version === 1 && r.slots[0].bytes > 0);

  var legacy = Core.createSaveStore({ key: 'k', storage: Core.createMemoryStorage({ k: JSON.stringify({ v: 4, t: 55 }) }) });
  var s = legacy.listSlots().slots[0];
  check('18 listSlots 兼容旧版 v/t 字段', s.saved_at === 55 && s.version === 4);

  var corrupt = Core.createSaveStore({ key: 'k', storage: Core.createMemoryStorage({ k: 'not json' }) });
  var sc = corrupt.listSlots().slots[0];
  check('19 listSlots 损坏条目仍列出并置空字段', sc.saved_at === null && sc.version === null && sc.bytes === 'not json'.length);
})();

(function () {
  var events = [];
  var store = Core.createSaveStore({
    key: 'k', storage: Core.createMemoryStorage(), onCreate: null,
    onEvent: function (type, payload) { events.push(type); if (type === 'save_completed') throw new Error('listener boom'); }
  });
  store.save({ a: 1 });
  store.load();
  store.load();
  check('20 onEvent 事件顺序且监听器异常隔离', events.join(',') === 'save_completed,load_completed,load_completed');

  var helper = Core.createSaveStore({ key: 'k', storage: Core.createMemoryStorage(), slotMode: 'multi' });
  helper.save({ a: 1 }, 's');
  var cls = new Core.SaveStore({ key: 'k', storage: Core.createMemoryStorage(), slot_mode: 'multi' });
  cls.save({ a: 2 }, 's2');
  check('21 createSaveStore 与 SaveStore 构造器均可使用', helper.listSlots().slots[0].slot === 's' &&
    helper.list_slots().slots[0].slot === 's' && cls.load('s2').data.a === 2);
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);