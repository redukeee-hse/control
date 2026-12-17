'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const win = require('../src/win');
const { Store } = require('../src/store');
const { Tracker } = require('../src/tracker');

const CHROME = { pid: 1, exePath: 'C:\\Apps\\chrome.exe', title: 'Chrome' };
const CODE = { pid: 2, exePath: 'C:\\Apps\\Code.exe', title: 'Code' };

function world() {
  const state = { fg: CHROME, idle: 0 };
  win.foreground = () => state.fg;
  win.idleMs = () => state.idle;
  return state;
}

function setup(start) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'control-test-'));
  const store = new Store(dir);
  const clock = { t: start.getTime() };
  const tracker = new Tracker({ store, now: () => clock.t, isExcluded: (fg) => fg.pid === 99 });
  const tick = (seconds = 1) => {
    for (let i = 0; i < seconds; i++) {
      clock.t += 1000;
      tracker.tick();
    }
  };
  return { dir, store, tracker, tick, clock };
}

test('секунды попадают в приложение, а минута закрепляется за лидером', () => {
  const w = world();
  const { store, tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(59);
  assert.equal(tracker.day.total, 59);
  assert.equal(tracker.day.runs.length, 0, 'минута ещё не закрыта');

  tick(1);
  assert.deepEqual(tracker.day.runs, [[540, 1, 0]], 'минута 9:00 закреплена за Chrome');
  assert.equal(store.apps[0].name, 'Google Chrome');
  assert.equal(tracker.day.seconds.get(0), 60);

  w.fg = CODE;
  tick(40);
  w.fg = CHROME;
  tick(20);
  tick(1);
  assert.deepEqual(tracker.day.runs[1], [541, 1, 1], 'минута достаётся приложению с большинством секунд (40 против 20)');
  assert.equal(tracker.day.seconds.get(1), 40);
  assert.equal(tracker.day.switches, 2, 'Chrome → Code и Code → Chrome');
  assert.equal(tracker.day.total, 121);
});

test('простой не считается', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(30);
  w.idle = 10 * 60_000;
  tick(30);
  const live = tracker.live();
  assert.equal(live.status, 'idle');
  assert.equal(live.current, null);
  assert.equal(tracker.day.total, 30);

  w.idle = 1000;
  tick(1);
  assert.equal(tracker.live().status, 'active');
  assert.equal(tracker.day.total, 31);
});

test('минута с малым числом секунд не попадает в ленту', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(10);
  w.idle = 10 * 60_000;
  tick(51);
  assert.equal(tracker.day.runs.length, 0, '10 секунд — меньше порога 15');
  assert.equal(tracker.day.total, 10, 'но точные секунды сохранены');
});

test('пауза приостанавливает учёт', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(20);
  tracker.setPaused(true);
  tick(20);
  assert.equal(tracker.day.total, 20);
  assert.equal(tracker.live().status, 'paused');
  assert.ok(tracker.live().pausedAt);

  tracker.setPaused(false);
  w.idle = 0;
  tick(1);
  assert.equal(tracker.day.total, 21);
  assert.equal(tracker.live().pausedAt, null);
});

test('собственное окно и системные программы пропускаются и не попадают в реестр', () => {
  const w = world();
  const { store, tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));
  tracker.isExcluded = (fg) => {
    if (fg.pid === 99) return { reason: 'self', name: '' };
    if (/explorer/i.test(fg.exePath)) return { reason: 'system', name: 'Проводник' };
    return null;
  };

  w.fg = { pid: 99, exePath: 'C:\\Apps\\electron.exe', title: 'Control' };
  tick(5);
  assert.equal(tracker.live().status, 'skipped');
  assert.equal(tracker.live().skipped.reason, 'self');

  w.fg = { pid: 7, exePath: 'C:\\Windows\\explorer.exe', title: 'dist' };
  tick(5);
  assert.equal(tracker.live().skipped.reason, 'system');
  assert.equal(tracker.live().skipped.name, 'Проводник');
  assert.equal(tracker.live().current, null);

  w.fg = null;
  tick(5);
  assert.equal(tracker.live().skipped.reason, 'unknown');

  assert.equal(tracker.day.total, 0);
  assert.equal(store.apps.length, 0, 'исключённые программы не регистрируются');
  assert.equal(tracker.day.runs.length, 0);

  w.fg = CHROME;
  tick(5);
  assert.equal(tracker.live().status, 'active');
  assert.equal(tracker.live().skipped, null);
  assert.equal(tracker.day.total, 5);
});

test('данные сохраняются на диск и читаются обратно', () => {
  world();
  const { dir, store, tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(61);
  tracker.flush();

  assert.ok(fs.existsSync(path.join(dir, 'days', '2026-12-15.json')));
  assert.ok(fs.existsSync(path.join(dir, 'apps.json')));

  const again = new Store(dir);
  assert.deepEqual(again.listDays(), ['2026-12-15']);
  const day = again.loadDay('2026-12-15');
  assert.equal(day.total, 61);
  assert.deepEqual(day.runs, [[540, 1, 0]]);
  assert.equal(day.seconds.get(0), 61);
  assert.equal(again.apps[0].path, CHROME.exePath);
});

test('в полночь начинается новый день', () => {
  world();
  const { store, tracker, tick } = setup(new Date(2026, 11, 15, 23, 59, 0));

  tick(59);
  assert.equal(tracker.day.date, '2026-12-15');
  assert.equal(tracker.day.runs.length, 0, 'последняя минута суток ещё открыта');

  tick(1);
  assert.equal(tracker.day.date, '2026-12-16');
  assert.equal(tracker.day.total, 1);
  assert.equal(tracker.live().todaySeconds, 1);
  assert.deepEqual(store.listDays(), ['2026-12-15'], 'новый день живёт в памяти до первого сброса');
  assert.deepEqual(store.loadDay('2026-12-15').runs, [[1439, 1, 0]], 'прошедший день закрыт и сохранён');

  tracker.flush();
  assert.deepEqual(store.listDays(), ['2026-12-15', '2026-12-16']);
});

test('после сброса реестр и дни пусты', () => {
  world();
  const { store, tracker, tick } = setup(new Date(2026, 11, 15, 9, 0, 0));

  tick(61);
  tracker.flush();
  tracker.reset();
  store.resetAll();

  assert.deepEqual(store.listDays(), []);
  assert.equal(store.apps.length, 0);
  assert.equal(tracker.day, null);
});

const { period } = require('../src/period');

test('выбранный день суммирует сеансы, учитывает исключения и не меняется от текущей активности', () => {
  const w = world();
  const { store, tracker, tick } = setup(new Date(2024, 1, 29, 23, 59, 0));
  tick(20);
  w.fg = CODE;
  tick(10);
  w.fg = CHROME;
  tick(35);
  const select = (date, ignore = () => false) => period(store, tracker.day, 'today', date, '2024-03-01', ignore);
  const day = select('2024-02-29').days[0];
  assert.deepStrictEqual(day.seconds, [[0, 49], [1, 10]]);
  tick(60);
  assert.deepStrictEqual(select('2024-02-29').days[0], day);
  assert.equal(select('2024-02-29', i => i === 0).days[0].total, 10);
  assert.deepStrictEqual(select('2024-02-28').days, []);
  for (const bad of ['2024-02-30', '../apps', '2024-03-02', null]) {
    assert.equal(select(bad).days[0].total, 66);
  }
});

test('неделя включает семь календарных дней даже при пропусках и смене года', () => {
  const days = ['2025-12-26','2025-12-27','2025-12-30'];
  const build = date => ({ date, total: 5, switches: 0, seconds: new Map([[0,5]]), runs: [] });
  const store = { listDays: () => days, loadDay: build };
  const select = range => period(store, build('2026-01-02'), range, null, '2026-01-02', () => false);
  assert.deepStrictEqual(select('week').days.map(d => d.date), ['2025-12-27','2025-12-30','2026-01-02']);
  assert.equal(select('all').days.length, 4);
});

test('сайты Comet входят во время браузера, сохраняются по дням и скрываются с ним', () => {
  const w = world();
  w.fg = { pid: 7, exePath: 'C:\\Apps\\comet.exe', title: 'Не сохранять' };
  const { tracker, store, tick } = setup(new Date(2026, 11, 17, 23, 59, 54));
  const hosts = ['vk.ru', 'stepik.org', 'vk.ru', null, 'vk.ru', 'stepik.org'];
  tracker.comet = {
    read(pid, done) {
      assert.equal(pid, 7);
      const host = hosts.shift();
      if (host) done(host);
    },
    stop() {}
  };
  tick(6);
  const old = store.loadDay('2026-12-17');
  assert.equal(old.total, 5);
  assert.deepStrictEqual(old.sites, [[0, 'vk.ru', 3], [0, 'stepik.org', 1]]);
  assert.equal(tracker.day.total, 1);
  assert.deepStrictEqual(tracker.day.sites, [[0, 'stepik.org', 1]]);
  const select = ignore => period(store, tracker.day, 'all', null, '2026-12-18', ignore);
  assert.deepStrictEqual(select(() => true).days, []);
  assert.equal(select(() => false).days.reduce((sum, d) => sum + d.total, 0), 6);
});

test('при простое проверяем домен Comet, пауза отменяет отложенный ответ', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 17, 12));
  let reads = 0;
  let finish;
  tracker.comet = { read(pid, done) { reads++; finish = done; }, stop() {} };
  tick();
  w.fg = { pid: 8, exePath: 'C:\\Apps\\Comet.exe' };
  w.idle = 600000;
  tick();
  w.idle = 0;
  tick();
  tracker.setPaused(true);
  finish('vk.ru');
  tick();
  assert.equal(reads, 2);
  assert.deepStrictEqual(tracker.day.sites, []);
});

test('модуль Comet принимает только домены', () => {
  const { validHost } = require('../src/comet');
  for (const host of ['vk.ru', 'stepik.org', 'web.telegram.org', 'xn--d1acufc.xn--p1ai']) assert.ok(validHost(host));
  for (const value of ['https://vk.ru', 'vk.ru/user', 'stepik.org?q=abc', 'a@vk.ru', '127.0.0.1', '', 'foo bar']) assert.ok(!validHost(value));
});

test('YouTube в активном Comet продолжает учёт без ввода даже через полночь', () => {
  const w = world();
  const { tracker, store, tick } = setup(new Date(2026, 11, 17, 23, 59, 57));
  w.fg = { pid: 7, exePath: 'C:\\Apps\\comet.exe' };
  let host = 'youtube.com';
  tracker.comet = { read(pid, done) { done(host); }, stop() {} };
  tick();
  w.idle = 300000;
  tick(2);
  assert.deepStrictEqual(store.loadDay('2026-12-17').sites, [[0, 'youtube.com', 2]]);
  w.idle = 3600000;
  tick(60);
  assert.equal(tracker.status, 'active');
  assert.equal(tracker.day.total, 61);
  assert.deepStrictEqual(tracker.day.sites, [[0, 'youtube.com', 61]]);
  assert.deepStrictEqual(tracker.day.runs, [[0, 1, 0]]);
  for (host of ['stepik.org', 'notyoutube.com', 'youtube.com.example.org', '']) {
    tick();
    assert.equal(tracker.status, 'idle');
  }
  assert.equal(tracker.day.total, 61);
  host = 'm.youtube.com';
  tick();
  assert.equal(tracker.day.total, 62);
  w.fg = CODE;
  tick();
  assert.equal(tracker.status, 'idle');
  assert.equal(tracker.day.total, 62);
});

test('YouTube не отменяет блокировку, исключения, отключение сайтов и ручную паузу', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 17, 12));
  w.idle = 700000;
  w.fg = { pid: 99, exePath: 'C:\\Apps\\comet.exe' };
  let reads = 0;
  tracker.comet = { read(pid, done) { reads++; done('youtube.com'); }, stop() {} };
  tick();
  w.fg.pid = 7;
  tracker.locked = true;
  tick();
  tracker.locked = false;
  tracker.setPaused(true);
  tick();
  tracker.setPaused(false);
  tracker.comet = null;
  tick();
  assert.equal(reads, 0);
  assert.equal(tracker.day.total, 0);
});

test('запоздавший ответ YouTube после смены окна не засчитывается', () => {
  const w = world();
  const { tracker, tick } = setup(new Date(2026, 11, 17, 12));
  w.idle = 600000;
  w.fg = { pid: 7, exePath: 'C:\\Apps\\comet.exe' };
  let finish;
  tracker.comet = { read(pid, done) { finish = done; }, stop() {} };
  tick();
  w.fg = CODE;
  tick();
  finish('youtube.com');
  assert.equal(tracker.day.total, 0);
  assert.deepStrictEqual(tracker.day.sites, []);
});

const { profile, change, alerts } = require('../src/personal');
const { summarize, csv } = require('../renderer/metrics');

test('категории сайта замещают часть времени браузера, ручные настройки приоритетнее', () => {
  const p = profile();
  const report = () => summarize([[0, 100], [1, 200]], [[0,'stepik.org',60],[0,'vk.ru',30]],
    [{ name: 'Comet' }, { name: 'Word' }], p.rules);
  assert.deepStrictEqual(report().groups, { focus: 260, neutral: 10, distract: 30 });
  change(p, 'category', {key:'site:vk.ru', value:'focus'});
  assert.equal(report().groups.focus,290);
  change(p, 'category', {key:'site:vk.ru', value:'auto'});
  assert.equal(report().groups.distract,30);
  assert.equal(report().rows.get('app:0').sec,100);
  assert.throws(() => change(p,'limit',{key:'site:vk.ru/path',value:1}));
});

test('уведомления за пять минут, при достижении лимита и цели приходят один раз за день', () => {
  const p = profile();
  change(p,'goal',{value:30});
  change(p,'limit',{key:'site:stepik.org',name:'stepik.org',value:30});
  const run = (sec, date = '2026-12-17') => alerts(p, summarize([[0,sec]], [[0,'stepik.org',sec]], [{name:'Comet'}]), date);
  assert.equal(run(1499).length,0);
  assert.equal(run(1500).length,1);
  assert.equal(run(1501).length,0);
  assert.equal(run(1800).length,2);
  assert.equal(run(1801).length,0);
  assert.equal(run(1500,'2026-12-18').length,1);
  change(p,'reminders',{value:false});
  assert.equal(run(1800,'2026-12-18').length,0);
});

test('таймер не удваивает итог, переживает простой и сохраняет раздельные сеансы', () => {
  const w = world();
  w.fg = {pid:5, exePath:'C:\\Apps\\comet.exe'};
  const {tracker, tick, store} = setup(new Date(2026,11,17,9));
  tracker.comet = {read(_, done) {done('stepik.org');}, stop() {}};
  tracker.taskId = 'lesson';
  tick(3);
  w.idle = 600000;
  tick(4);
  w.idle = 0;
  tick(2);
  tracker.setPaused(true);
  tick(4);
  tracker.setPaused(false);
  tracker.taskId = null;
  tick();
  tracker.flush();
  const day = store.loadDay('2026-12-17');
  assert.equal(day.total,6);
  assert.deepStrictEqual(day.tasks,[[0,'lesson',5]]);
  assert.deepStrictEqual(day.sessions,[[0,'stepik.org',32401,3],[0,'stepik.org',32408,2],[0,'stepik.org',32414,1]]);
  assert.deepStrictEqual(period(store,tracker.day,'all',null,'2026-12-17',()=>true).days,[]);
});

test('отчёт по датам включает обе границы и отбрасывает неверный диапазон', () => {
  const store = { listDays: () => ['2026-01-01','2026-01-02','2026-01-31'], loadDay: date => ({date, seconds:[[0,1]],runs:[]}) };
  const get = (range, from, to) => period(store,null,range,{from,to},'2026-01-31',()=>false);
  assert.equal(get('month').days.length,2);
  assert.equal(get('custom','2026-01-01','2026-01-02').days.length,2);
  assert.throws(()=>get('custom','2026-01-02','2026-01-01'));
  assert.throws(()=>get('custom','2026-01-02','2026-02-01'));
  assert.ok(csv([['=test','"']]).includes("'=test"));
});

test('обновление пакета Windows сохраняет один индекс приложения и общее время', () => {
  const { dir, store } = setup(new Date(2026, 11, 17));
  const pkg = v => 'C:/Program Files/WindowsApps/OpenAI.Codex_' + v + '_x64__abc/app/ChatGPT.exe';
  const paths = [pkg('26.12.1.0'), 'C:/Apps/ZCode.exe', pkg('26.12.2.0')];
  fs.writeFileSync(store.registryFile, JSON.stringify(paths.map(p => ({id:p.toLowerCase(),path:p,name:path.basename(p)}))));
  store.writeSettings({personal:{rules:{'app:2':'focus'},limits:{'app:2':{minutes:90}}}});
  store.saveDay({ date:'2026-12-17', total:120, switches:1, seconds:new Map([[0,40],[1,20],[2,60]]),
    runs:[[1,1,0],[2,1,2]], tasks:[[2,'lesson',60]], sites:[], sessions:[] });
  const again = new Store(dir);
  const day = again.loadDay('2026-12-17');
  assert.deepStrictEqual([...day.seconds], [[0,100],[1,20]]);
  assert.equal(day.total,120);
  assert.deepStrictEqual(day.runs,[[1,1,0],[2,1,0]]);
  assert.deepStrictEqual(day.tasks,[[0,'lesson',60]]);
  assert.equal(again.ensureApp(pkg('26.12.3.0')),0);
  assert.equal(again.apps[0].path,pkg('26.12.3.0'));
  assert.equal(again.readSettings({}).personal.rules['app:0'],'focus');
  assert.equal(again.readSettings({}).personal.limits['app:0'].minutes,90);
  assert.notEqual(again.ensureApp('D:/Other/ChatGPT.exe'),0);
  again.saveDay(day);
  assert.equal(again.loadDay(day.date).seconds.get(0),100);
});

test('версии установщика Windows объединяются без затрагивания посторонних программ', () => {
  const { store } = setup(new Date(2026, 11, 17));
  assert.equal(store.ensureApp('C:/Windows/System32/msiexec.exe'), store.ensureApp('C:/Windows/SysWOW64/MSIEXEC.EXE'));
  assert.notEqual(store.ensureApp('D:/test/msiexec.exe'),0);
});

test('Comet icons match exact domains, tolerate missing databases and refresh cached misses', t => {
  const { SiteIcons } = require('../src/favicons');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'control-favicons-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const icons = new SiteIcons(root);
  const hosts = ['one.test', 'two.test', 'control-fallback.invalid', 'one.test/path'];
  const empty = { 'one.test': '', 'two.test': '', 'control-fallback.invalid': '' };
  assert.deepStrictEqual(icons.get(hosts), empty);
  const png = require('./favicon-fixture')(root);
  assert.deepStrictEqual(icons.get(hosts), empty);
  icons.clear();
  assert.deepStrictEqual(icons.get(hosts), { ...empty, 'one.test': png, 'two.test': png });
});
