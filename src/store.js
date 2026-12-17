'use strict';

const fs = require('fs');
const path = require('path');
const { appName } = require('./names');
const { validHost } = require('./comet');

// Данные лежат в открытых JSON-файлах: реестр приложений, по файлу на день и настройки.
// День хранит точные секунды по приложениям и «ленту» — отрезки по минутам.

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;

// Версия пакета меняется при обновлении. Издатель, пакет и путь внутри
// пакета остаются частью ключа, чтобы не склеить разные программы.
function appKey(exePath) {
  return exePath.toLowerCase().replaceAll('/', '\\')
    .replace(/(\\windowsapps\\[^\\]+)_\d+\.\d+\.\d+\.\d+(_[^\\]+\\)/, '$1$2')
    .replace(/^(.:\\windows\\)syswow64(\\msiexec\.exe)$/, '$1system32$2');
}

function writeAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function newDay(date) {
  return { date, total: 0, switches: 0, seconds: new Map(), runs: [], sites: [], sessions: [], tasks: [] };
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.daysDir = path.join(dir, 'days');
    this.registryFile = path.join(dir, 'apps.json');
    this.settingsFile = path.join(dir, 'settings.json');
    fs.mkdirSync(this.daysDir, { recursive: true });

    this.apps = [];
    this.registryDirty = false;
    this.loadRegistry();
  }

  loadRegistry() {
    const data = readJson(this.registryFile, null);
    this.apps = Array.isArray(data) ? data.filter((a) => a && typeof a.id === 'string') : [];
    this.keys = new Map();
    this.aliases = new Map();
    this.apps.forEach((meta, idx) => {
      const key = appKey(meta.path || meta.id);
      if (!this.keys.has(key)) this.keys.set(key, idx);
      else {
        const first = this.keys.get(key);
        this.aliases.set(idx, first);
        if (meta.path && fs.existsSync(meta.path)) this.apps[first].path = meta.path;
      }
    });
  }

  // Индекс приложения в реестре: он же задаёт цвет в ленте и ссылку из файлов дней.
  ensureApp(exePath) {
    const id = appKey(exePath);
    let idx = this.keys.get(id);
    if (idx === undefined) {
      this.apps.push({ id, name: appName(exePath), path: exePath });
      idx = this.apps.length - 1;
      this.keys.set(id, idx);
      this.registryDirty = true;
    } else if (this.apps[idx].path !== exePath) {
      this.apps[idx].path = exePath;
      this.registryDirty = true;
    }
    return idx;
  }

  saveRegistry() {
    if (!this.registryDirty) return;
    writeAtomic(this.registryFile, JSON.stringify(this.apps));
    this.registryDirty = false;
  }

  dayFile(date) {
    return path.join(this.daysDir, `${date}.json`);
  }

  listDays() {
    return fs.readdirSync(this.daysDir)
      .map((name) => (DAY_FILE.exec(name) || [])[1])
      .filter(Boolean)
      .sort();
  }

  loadDay(date) {
    const raw = readJson(this.dayFile(date), null);
    if (!raw || typeof raw !== 'object') return null;

    const day = newDay(date);
    day.total = Number(raw.total) || 0;
    day.switches = Number(raw.switches) || 0;
    for (const [idx, sec] of Object.entries(raw.seconds || {})) {
      const n = Number(sec);
      if (n > 0) day.seconds.set(Number(idx), n);
    }
    if (Array.isArray(raw.sites)) {
      day.sites = raw.sites.filter(row => Array.isArray(row) && row.length === 3 &&
        day.seconds.has(row[0]) && validHost(row[1]) && Number.isSafeInteger(row[2]) && row[2] > 0);
    }
    if (Array.isArray(raw.sessions)) day.sessions = raw.sessions.filter(row =>
      Array.isArray(row) && row.length === 4 && day.seconds.has(row[0]) && validHost(row[1]) &&
      Number.isSafeInteger(row[2]) && row[2] >= 0 && row[2] < 86400 && Number.isSafeInteger(row[3]) && row[3] > 0);
    if (Array.isArray(raw.tasks)) day.tasks = raw.tasks.filter(row =>
      Array.isArray(row) && row.length === 3 && day.seconds.has(row[0]) && typeof row[1] === 'string' &&
      Number.isSafeInteger(row[2]) && row[2] > 0);
    day.runs = Array.isArray(raw.runs)
      ? raw.runs.filter((r) => Array.isArray(r) && r.length === 3 && r.every(Number.isFinite))
      : [];
    // Исторические номера в apps.json не переиспользуем.
    for (const [old, idx] of this.aliases) {
      if (!day.seconds.has(old)) continue;
      day.seconds.set(idx, (day.seconds.get(idx) || 0) + day.seconds.get(old));
      day.seconds.delete(old);
    }
    for (const run of day.runs) run[2] = this.aliases.get(run[2]) ?? run[2];
    for (const rows of [day.sites, day.tasks, day.sessions]) {
      for (const row of rows) row[0] = this.aliases.get(row[0]) ?? row[0];
    }
    return day;
  }

  saveDay(day) {
    const seconds = {};
    for (const [idx, sec] of day.seconds) seconds[idx] = sec;
    writeAtomic(this.dayFile(day.date), JSON.stringify({
      version: 1,
      date: day.date,
      total: day.total,
      switches: day.switches,
      seconds,
      sites: day.sites,
      sessions: day.sessions,
      tasks: day.tasks,
      runs: day.runs
    }));
  }

  readSettings(defaults) {
    const raw = readJson(this.settingsFile, {});
    for (const group of [raw?.personal?.rules, raw?.personal?.limits]) {
      if (!group) continue;
      for (const [old, idx] of this.aliases) {
        if (Object.hasOwn(group, 'app:' + old)) {
          group['app:' + idx] = group['app:' + old];
          delete group['app:' + old];
        }
      }
    }
    return raw && typeof raw === 'object' ? { ...defaults, ...raw } : { ...defaults };
  }

  writeSettings(settings) {
    writeAtomic(this.settingsFile, JSON.stringify(settings, null, 2));
  }

  resetAll() {
    for (const date of this.listDays()) fs.rmSync(this.dayFile(date), { force: true });
    fs.rmSync(this.registryFile, { force: true });
    this.apps = [];
    this.keys.clear();
    this.aliases.clear();
    this.registryDirty = false;
  }
}

module.exports = { Store, newDay };
