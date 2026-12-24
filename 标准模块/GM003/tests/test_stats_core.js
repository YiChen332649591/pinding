/* GM003 经典 JS 核心自测（Node） */
'use strict';

var path = require('path');
var Core = require(path.join(__dirname, '..', 'standard', 'web', 'gm003_stats_core.js'));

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

(function () {
  check('01 常量与导出', Core.MODULE_CODE === 'GM003' && Core.MODULE_ID === 'generic:unit-stats' &&
    Core.BP_DENOMINATOR === 10000 && Core.PROVIDES.indexOf('unit.stats') >= 0 &&
    typeof Core.createUnitStats === 'function' && typeof Core.formatBasisPoints === 'function' &&
    typeof Core.formatMultiplier === 'function');
})();

(function () {
  var st = Core.createUnitStats();
  var d = st.get();
  check('02 默认属性值', d.base.attack === 0 && d.base.crit_damage === 15000 && d.bonus.attack === 0 && d.final.crit_damage === 15000 && d.rules.length === 5);
})();

(function () {
  var st = Core.createUnitStats({ base: { attack: 120, defense: 60, max_health: 1000, max_mana: 200, crit_rate: 500 } });
  st.setBonus({ attack: 10, attack_bonus_pct: 1500, crit_rate: 2500, crit_damage: 2000 });
  var f = st.get().final;
  check('03 基础 / 加成 / 最终公式',
    f.attack === 150 && f.defense === 60 && f.max_health === 1000 && f.max_mana === 200 &&
    f.attack_pct === 11500 && f.crit_rate === 3000 && f.crit_damage === 17000);
  check('04 结果字段完整且概率封顶', f.tenacity === 0 && f.dodge === 0 &&
    st.setBonus({ crit_rate: 20000 }).final.crit_rate === 10000 &&
    st.setBonus({ crit_rate: -20000 }).final.crit_rate === 0);
})();

(function () {
  var st = Core.createUnitStats({ base: { attack: 100, crit_damage: 15000 } });
  st.addBonus({ attack: 20, attack_bonus_pct: 1000 });
  var f1 = st.get().final;
  st.addBonus({ attack: 10 });
  var f2 = st.get().final;
  check('05 addBonus 累加并重算', f1.attack === 132 && f2.attack === 143);
  var r = st.setBase({ attack: 200, defense: 80 });
  check('06 setBase 替换基础值并返回完整状态', r.final.attack === 253 && r.final.defense === 80 && st.compute().final.attack === 253);
})();

(function () {
  var st = Core.createUnitStats({ base: { crit_damage: 15000 } });
  st.setBonus({ crit_damage: 20000 });
  check('07 crit_damage 允许超过 10000', st.get().final.crit_damage === 35000 && st.get().final.crit_damage > Core.BP_DENOMINATOR);
  check('08 非法数字抛 TypeError', (function () {
    try { st.setBase({ attack: 'x' }); return false; } catch (e) { return e instanceof TypeError; }
  })());
})();

(function () {
  var events = [];
  var st = Core.createUnitStats({ onChange: function (e) { events.push(e); } });
  st.setBase({ attack: 10 });
  st.setBonus({ attack: 5 });
  st.addBonus({ attack: 2 });
  var reasons = events.map(function (e) { return e.reason; }).join(',');
  check('09 onChange 事件 reason 与 prev/next', reasons === 'set_base,set_bonus,add_bonus' &&
    events[0].type === 'stats_changed' && events[2].next.final.attack === 17);

  var subEvents = [];
  var unsub = st.subscribe(function (e) { subEvents.push(e.reason); });
  st.setBase({ attack: 20 });
  unsub();
  st.setBase({ attack: 30 });
  check('10 subscribe / unsubscribe 生效', subEvents.join(',') === 'set_base');
  var bad = Core.createUnitStats({ onChange: function () { throw new Error('boom'); } });
  check('11 onChange 抛错隔离', bad.setBase({ attack: 1 }).final.attack === 1);
})();

(function () {
  check('12 万分比 / 倍率格式化',
    Core.formatBasisPoints(15000) === '150%' && Core.formatBasisPoints(500) === '5%' &&
    Core.formatBasisPoints(125) === '1.25%' && Core.formatBasisPoints(-300) === '-3%' &&
    Core.formatMultiplier(15000) === '1.5 倍' && Core.formatMultiplier(10000) === '1 倍' &&
    Core.formatMultiplier(12500) === '1.25 倍');
  var st = Core.createUnitStats({ base: { attack: 120, crit_rate: 500 } });
  var panel = st.getPanelModel();
  check('13 getPanelModel 输出 8 行且含显示文本', panel.length === 8 &&
    panel[2].key === 'attack' && panel[2].display.indexOf('1 倍') >= 0 &&
    panel[4].key === 'crit_rate' && panel[4].display === '5%');
  check('14 蛇形 / 驼峰别名与构造器', typeof st.set_base === 'function' && typeof st.get_panel_model === 'function' &&
    new Core.UnitStats({ base: { attack: 9 } }).get().final.attack === 9);
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);