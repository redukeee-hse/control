'use strict';

const { app, dialog, Notification } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Store, newDay } = require('../src/store');
const { dateKey } = require('../src/tracker');
const win = require('../src/win');

const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'control-ipc-'));
process.env.CONTROL_USER_DATA_DIR = dir;
process.env.CONTROL_DATA_DIR = path.join(dir, 'data');
const store = new Store(process.env.CONTROL_DATA_DIR);
const yesterday = new Date();
yesterday.setDate(yesterday.getDate() - 1);
const day = newDay(dateKey(yesterday));
const exePath = 'C:\\Apps\\Chrome.exe';
day.total = 3661;
day.seconds.set(store.ensureApp(exePath), day.total);
store.saveRegistry();
store.saveDay(day);
win.foreground = () => ({ pid: 42, exePath, title: 'Test' });
win.idleMs = () => 0;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const csvFile = path.join(dir,'report.csv');
const notices = [];
Notification.isSupported = () => true;
Notification.prototype.show = function () { notices.push(this.body); };
dialog.showSaveDialog = async () => ({ filePath: csvFile, canceled: false });
const timeout = setTimeout(() => app.exit(1), 20000);
app.on('browser-window-created', (_, window) => {
  window.show = () => {};
  const run = script => window.webContents.executeJavaScript(script);
  window.webContents.once('did-finish-load', async () => {
    try {
      await wait(800);
      assert.equal(await run('typeof window.control.getSnapshot'), 'function');
      await run('prev.click()');
      await wait(1300);
      assert.equal(await run('totalMain.textContent'), '1 ч 1 мин');
      assert.equal(await run("document.querySelector('.app-time').textContent"), '1 ч 1 мин 1 с');
      await run("apps.querySelector('[data-ignore]').click();removeDialog.querySelector('.btn-danger').click()");
      await wait(300);
      assert.equal(await run('totalMain.textContent'), '0 с');
      await run("control.unignoreApp('chrome.exe')");
      const restored = await run("control.getSnapshot('all')");
      assert.equal(restored.days[0].total,3661);
      await run('today.click()');
      await wait(1400);
      assert.equal(await run('error.hidden'), true);
      assert.equal(await run("document.querySelector('.app-time').textContent === totalMain.textContent"), true);
      assert.ok(await run('parseInt(totalMain.textContent) >= 3'));
      await run(`(async () => {
        await control.personal('theme', { value: 'light' });
        await control.personal('category', { key: 'app:0', value: 'focus' });
        const created = await control.personal('task', { name: 'Урок', project: 'Тест' });
        await control.personal('timer', { id: created.personal.tasks[0].id });
      })()`);
      await wait(1400);
      const snap = await run("control.getSnapshot('today')");
      assert.equal(snap.personal.theme, 'light');
      assert.equal(snap.personal.rules['app:0'], 'focus');
      assert.equal(snap.days[0].tasks[0][1],snap.live.taskId);
      assert.ok(snap.days[0].tasks[0][2] > 0);
      assert.equal(store.readSettings({}).personal.tasks[0].project, 'Тест');
      assert.ok(await run("control.exportCsv(Metrics.csv([['Тест',10]]))"));
      assert.ok(fs.readFileSync(csvFile,'utf8').includes('Тест'));
      await run("control.personal('limit', {key:'app:0', value:6,name:'Chrome'})");
      const { Tracker } = require('../src/tracker');
      const original = Tracker.prototype.record;
      // Перед очередным тактом подводим тестовые часы к обоим порогам.
      const times = [59, 359, 360];
      Tracker.prototype.record = function (...args) {
        const sec = times.shift();
        if (sec !== undefined) {
          this.day.seconds.set(0, sec);
          this.day.total = sec;
        }
        original.apply(this, args);
      };
      await wait(3400);
      Tracker.prototype.record = original;
      assert.equal(notices.length, 2);
      assert.match(notices[0], /5 минут/);
      assert.match(notices[1], /исчерпан/);
      clearTimeout(timeout);
      console.log('IPC OK');
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../main');
