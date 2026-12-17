'use strict';

const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const {
  app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, powerMonitor, Notification, dialog
} = require('electron');
const { Store } = require('./src/store');
const { packageIcons } = require('./src/icons');
const { Tracker, dateKey } = require('./src/tracker');
const { processName, systemAppName, ignoredLabel } = require('./src/ignore');

const { period } = require('./src/period');
const { profile, change, alerts } = require('./src/personal');
const { summarize } = require('./renderer/metrics');
const { CometReader } = require('./src/comet');
const { SiteIcons } = require('./src/favicons');
const siteIcons = new SiteIcons();
const comet = new CometReader(app.isPackaged ? path.join(process.resourcesPath, 'CometAddress.exe') : undefined);

const DEFAULT_SETTINGS = { idleMinutes: 5, autostart: false, hintShown: false, ignoredApps: [], cometSites: true };
const IDLE_CHOICES = [2, 5, 10, 15, 30];

let win = null;
let tray = null;
let quitting = false;
let store = null;
let tracker = null;
let settings = { ...DEFAULT_SETTINGS };
const iconCache = new Map();

function dataDirectory() {
  if (process.env.CONTROL_DATA_DIR) return path.resolve(process.env.CONTROL_DATA_DIR);
  return path.join(app.getPath('userData'), 'data');
}

// В собранном виде любая копия Control (например, второй профиль) — это всё ещё сам Control.
function ownExecutable() {
  return app.isPackaged ? process.execPath : '';
}

function isIgnoredPath(exePath) {
  return ignoredLabel(exePath, settings.ignoredApps, ownExecutable());
}

// Почему окно не учитывается: это сам Control либо системная или исключённая программа.
function exclusionOf(fg) {
  if (fg.pid === process.pid) return { reason: 'self', name: '' };
  const label = isIgnoredPath(fg.exePath);
  if (!label) return null;
  const own = ownExecutable();
  return { reason: own && processName(fg.exePath) === processName(own) ? 'self' : 'system', name: label };
}

function isIgnoredIdx(idx) {
  const meta = store.apps[idx];
  return Boolean(meta && isIgnoredPath(meta.path));
}

// Из текущих итогов убираем секунды, накопленные исключёнными программами до того, как их исключили.
function liveForUi(live) {
  if (!tracker.day || tracker.day.date !== live.today) return live;
  let ignored = 0;
  const seconds = [];
  for (const [idx, sec] of tracker.day.seconds) {
    if (isIgnoredIdx(idx)) ignored += sec;
    else seconds.push([idx, sec]);
  }
  const visible = new Set(seconds.map(([idx]) => idx));
  const sites = tracker.day.sites.filter(([idx]) => visible.has(idx));
  const tasks = tracker.day.tasks.filter(([idx]) => visible.has(idx));
  const last = tracker.day.sessions.at(-1);
  return { ...live, seconds, sites, tasks, session: last && visible.has(last[0]) ? last : null,
    todaySeconds: live.todaySeconds - ignored,
    minute: isIgnoredIdx(live.minute.idx) ? { ...live.minute, idx: -1 } : live.minute };
}

function logError(err) {
  try {
    fs.appendFileSync(path.join(dataDirectory(), 'errors.log'), `${new Date().toISOString()} ${err && err.stack ? err.stack : err}\n`);
  } catch {
    // лог не должен ронять приложение
  }
}

async function loadIcons(paths) {
  const missing = paths.filter(file => file && !iconCache.has(file) && !/[\r\n]/.test(file));
  if (!missing.length) return;
  const icons = await new Promise(resolve => {
    const child = execFile(comet.file, ['--icons'], {
      windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024
    }, (err, output) => resolve(err ? [] : output.split(/\r?\n/)));
    child.stdin?.on('error', () => resolve([]));
    child.stdin?.end(missing.join('\n') + '\n');
  });
  await Promise.all(missing.map(async (file, i) => {
    const themed = await packageIcons(file);
    if (themed) {
      iconCache.set(file, themed);
      return;
    }
    let data = '';
    if (icons[i]?.startsWith('iVBOR')) data = 'data:image/png;base64,' + icons[i];
    else if (fs.existsSync(file)) {
      try {
        const image = await app.getFileIcon(file, { size: 'normal' });
        if (!image.isEmpty()) data = image.toDataURL();
      } catch { /* В интерфейсе останется буква. */ }
    }
    iconCache.set(file, { icon: data });
  }));
}

// Снимок для вкладки: дни с лентой и секундами, плюс имена и иконки задействованных приложений.
// Исключённые программы не попадают в снимок — их история не показывается.
async function buildSnapshot(range, date) {
  const snapshot = period(store, tracker.day, range, date, dateKey(new Date()), isIgnoredIdx);
  const used = new Set(snapshot.days.flatMap(day => day.seconds.map(([idx]) => idx)));
  const live = liveForUi(tracker.live());
  if (live.current) used.add(live.current.idx);
  const apps = {};
  await loadIcons([...used].map(idx => store.apps[idx]?.path));
  for (const idx of used) {
    const meta = store.apps[idx];
    apps[idx] = { name: meta ? meta.name : 'Неизвестно', comet: meta && processName(meta.path) === 'comet.exe',
      ...iconCache.get(meta?.path) };
  }

  const names = store.apps.map(a => ({ name: a.name }));
  const hosts = new Set(snapshot.days.flatMap(day => day.sites.map(([, host]) => host)));
  return { ...snapshot, live, apps, names, siteIcons: siteIcons.get(hosts), personal: settings.personal, generatedAt: Date.now() };
}

function overlay() {
  const light = settings.personal.theme === 'light';
  return { color: light ? '#ffffff' : '#101317', symbolColor: light ? '#414b58' : '#adb6c2', height: 48 };
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function formatTray(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

function updateTray() {
  if (!tray) return;
  const live = liveForUi(tracker.live());
  tray.setToolTip(live.paused ? 'Control · пауза' : `Control · ${formatTray(live.todaySeconds)} за сегодня`);
}

function setPaused(paused) {
  tracker.setPaused(paused);
  if (tray) tray.setContextMenu(buildTrayMenu());
  updateTray();
  return tracker.paused;
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Открыть Control', click: showWindow },
    { type: 'separator' },
    { label: tracker.paused ? 'Продолжить учёт' : 'Пауза', click: () => setPaused(!tracker.paused) },
    { type: 'separator' },
    { label: 'Выход', click: () => { quitting = true; app.quit(); } }
  ]);
}

function applySetting(key, value) {
  if (key === 'idleMinutes') {
    const n = Number(value);
    settings.idleMinutes = IDLE_CHOICES.includes(n) ? n : DEFAULT_SETTINGS.idleMinutes;
    tracker.setIdleThresholdMs(settings.idleMinutes * 60_000);
  } else if (key === 'cometSites') {
    settings.cometSites = Boolean(value);
    tracker.comet = settings.cometSites ? comet : null;
    if (!settings.cometSites) comet.stop();
  } else if (key === 'autostart') {
    settings.autostart = Boolean(value);
    app.setLoginItemSettings({
      openAtLogin: settings.autostart,
      path: process.execPath,
      args: app.isPackaged ? [] : [app.getAppPath()]
    });
  } else {
    return false;
  }
  store.writeSettings(settings);
  return true;
}

// Кого не учитывать: добавленное пользователем (можно вернуть) и системные программы,
// которые уже встречались в статистике.
function ignoredList() {
  const seen = new Set();
  const list = settings.ignoredApps
    .filter((item) => item && typeof item.name === 'string')
    .map((item) => {
      seen.add(item.name);
      return { name: item.name, label: item.label || item.name, removable: true };
    });
  const builtin = [];
  for (const meta of store.apps) {
    const label = systemAppName(meta.path);
    const name = processName(meta.path);
    if (!label || seen.has(name)) continue;
    seen.add(name);
    builtin.push({ name, label, removable: false });
  }
  return [...builtin, ...list];
}

function settingsPayload() {
  let autostart = settings.autostart;
  try {
    autostart = app.getLoginItemSettings().openAtLogin;
  } catch {
    // оставляем сохранённое значение
  }
  return { ...settings, autostart, idleChoices: IDLE_CHOICES, dataDir: dataDirectory(), ignored: ignoredList() };
}

function ignoreApp(idx) {
  const meta = store.apps[Number(idx)];
  if (!meta) return false;
  const name = processName(meta.path);
  if (systemAppName(meta.path)) return true;
  if (name === 'comet.exe') comet.stop();
  if (!settings.ignoredApps.some((item) => item.name === name)) {
    settings.ignoredApps.push({ name, label: meta.name });
    store.writeSettings(settings);
  }
  return true;
}

function unignoreApp(name) {
  const before = settings.ignoredApps.length;
  settings.ignoredApps = settings.ignoredApps.filter((item) => item.name !== String(name));
  if (settings.ignoredApps.length !== before) store.writeSettings(settings);
  return true;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 940,
    minHeight: 640,
    backgroundColor: overlay().color,
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Крестик прячет окно в трей: учёт продолжается в фоне.
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (!settings.hintShown && tray) {
      settings.hintShown = true;
      store.writeSettings(settings);
      tray.displayBalloon({
        title: 'Control продолжает учёт',
        content: 'Окно закрыто, но время по-прежнему считается. Чтобы выйти полностью, откройте меню значка в трее и выберите «Выход».'
      });
    }
  });
  win.on('closed', () => { win = null; });
}

function trayImage() {
  // Многослойная иконка даёт чёткий знак на любом масштабе; PNG остаётся запасным вариантом
  const ico = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.ico'));
  return ico.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')) : ico;
}

function createTray() {
  tray = new Tray(trayImage());
  tray.setToolTip('Control');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', showWindow);
}

function wireIpc() {
  const send = (channel, payload) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };
  ipcMain.handle('snapshot', (_event, range, date) => {
    const safe = ['today', 'week', 'month', 'custom', 'all'].includes(range) ? range : 'today';
    return buildSnapshot(safe, date);
  });
  ipcMain.handle('settings:get', () => settingsPayload());
  ipcMain.handle('personal', (_event, action, input) => {
    if (action === 'timer') {
      if (input.id && !settings.personal.tasks.some(t => t.id === input.id && !t.done)) throw new Error('Выберите открытую задачу');
      tracker.taskId = input.id || null;
    } else {
      const personal = structuredClone(settings.personal);
      change(personal, action, input);
      store.writeSettings({ ...settings, personal });
      settings.personal = personal;
      if (action === 'theme') win.setTitleBarOverlay(overlay());
      if (action === 'complete' && input.value && tracker.taskId === input.id) tracker.taskId = null;
    }
    return { personal: settings.personal, taskId: tracker.taskId };
  });
  ipcMain.handle('export', async (_event, csv) => {
    if (typeof csv !== 'string' || !csv.startsWith('\uFEFF"')) return false;
    const result = await dialog.showSaveDialog(win, {
      defaultPath: 'Control-' + dateKey(new Date()) + '.csv',
      filters: [{ name: 'Таблица CSV', extensions: ['csv'] }]
    });
    if (result.canceled || !result.filePath) return false;
    if (path.extname(result.filePath).toLowerCase() !== '.csv') throw new Error('Нужно расширение .csv');
    await fs.promises.writeFile(result.filePath, csv, 'utf8');
    return true;
  });
  ipcMain.handle('settings:set', (_event, key, value) => applySetting(key, value));
  ipcMain.handle('tracking:pause', (_event, paused) => setPaused(Boolean(paused)));
  ipcMain.handle('data:open', () => shell.openPath(dataDirectory()));
  ipcMain.handle('apps:ignore', (_event, idx) => ignoreApp(idx));
  ipcMain.handle('apps:unignore', (_event, name) => unignoreApp(name));
  ipcMain.handle('data:reset', () => {
    tracker.reset();
    store.resetAll();
    settings.personal = profile({ theme: settings.personal.theme });
    store.writeSettings(settings);
    iconCache.clear();
    siteIcons.clear();
    tracker.start();
    return true;
  });

  let lastSiteIcon;
  tracker.on('tick', (live) => {
    const forUi = liveForUi(live);
    const host = forUi.session?.[1];
    if (host && forUi.current?.idx === forUi.session[0]) {
      const icon = siteIcons.get([host])[host];
      if (icon && icon !== lastSiteIcon) forUi.siteIcon = icon;
      lastSiteIcon = icon;
    } else lastSiteIcon = null;
    send('tick', forUi);
    const p = settings.personal;
    if (live.status === 'active' && p.reminders && (p.goal || Object.keys(p.limits).length)) {
      const messages = alerts(p, summarize(forUi.seconds, forUi.sites, store.apps, p.rules), live.today);
      if (messages.length) {
        store.writeSettings(settings);
        for (const body of messages) {
          if (Notification.isSupported()) {
            const notice = new Notification({ title: 'Control', body });
            notice.on('click', showWindow);
            notice.show();
          } else tray?.displayBalloon({ title: 'Control', content: body });
        }
      }
    }
    if (live.todaySeconds % 60 === 0) updateTray();
  });
  tracker.on('minute', () => send('minute'));
}

process.on('uncaughtException', logError);

// Папка профиля называется явно, чтобы не делить её с другими программами с именем «Control».
// Через CONTROL_USER_DATA_DIR можно запустить вторую, изолированную копию приложения.
const profileDir = process.env.CONTROL_USER_DATA_DIR
  ? path.resolve(process.env.CONTROL_USER_DATA_DIR)
  : path.join(app.getPath('appData'), 'control-tracker');
app.setPath('userData', profileDir);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    app.setAppUserModelId('app.controltracker.desktop');

    const dir = dataDirectory();
    fs.mkdirSync(dir, { recursive: true });
    store = new Store(dir);
    settings = { ...DEFAULT_SETTINGS, ...store.readSettings(DEFAULT_SETTINGS) };
    settings.personal = profile(settings.personal);
    if (!Array.isArray(settings.ignoredApps)) settings.ignoredApps = [];

    tracker = new Tracker({
      store,
      comet: settings.cometSites ? comet : null,
      idleThresholdMs: settings.idleMinutes * 60_000,
      isExcluded: exclusionOf
    });

    powerMonitor.on('lock-screen', () => {
      tracker.locked = true;
      comet.stop();
    });
    powerMonitor.on('unlock-screen', () => { tracker.locked = false; });
    createWindow();
    createTray();
    wireIpc();
    tracker.start();

    app.on('activate', showWindow);
  });
}

app.on('before-quit', () => {
  quitting = true;
  if (tracker) tracker.stop();
});
