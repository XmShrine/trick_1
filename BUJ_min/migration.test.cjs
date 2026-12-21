const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(`${__dirname}/app.js`, 'utf8');
function app() {
  const context = vm.createContext({ localStorage: { getItem: () => null } });
  const run = code => vm.runInContext(code, context);
  run(source.slice(0, source.indexOf('/* ---------- change tracking')));
  run(source.slice(source.indexOf('function migrateTarget'), source.indexOf('/* ---------- views')));
  run(`let undo;
    function toast(msg, action) { undo = action; }
    function touch() {}
    const document = { querySelector: () => undo };
  `);
  return run;
}

test('跨年批量撤销恢复原状态，保留同名任务，重复点击不丢失撤销入口', () => {
  const run = app();
  run(`const a = 'day|2026-12-31|main', b = 'day|2026-12-31|light';
    const target = getList('day|2027-01-01|main');
    getList(a).push({id:'1', t:'task', x:'读书', s:'started'});
    getList(b).push({id:'2', t:'task', x:'散步'});
    migrateAll([a,b]);
    target.push({...target[0], id:'3'});
    migrateAll([a,b]);`);
  assert.equal(run("peekList(a)[0].s"), 'migrated');
  run('undo()');
  assert.equal(run('target.map(x => x.id).join()'), '3');
  assert.equal(run('peekList(a)[0].s'), 'started');
  assert.equal(run('peekList(b)[0].s'), undefined);
  assert.equal(run("peekList('day|2027-01-01|light').length"), 0);
  assert.equal(run('undo'), undefined);
});

test('周任务副本改动后保留，单条撤销可恢复已完成状态', () => {
  const run = app();
  run(`const ref = 'wk|2026-12-21|serious', list = getList(ref);
    list.push({id:'1', t:'task', x:'读书'}, {id:'2', t:'task', x:'散步', s:'done'});
    migrateAll([ref]);
    const next = getList('wk|2026-12-28|serious');
    next[0].p = true;
    undo();
    migrate(ref, list[1]);
    undo();`);
  assert.equal(run('next.length'), 1);
  assert.equal(run('next[0].p'), true);
  assert.equal(run('list.map(x => x.s).join()'), 'migrated,done');
});
