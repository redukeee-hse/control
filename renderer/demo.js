'use strict';

// Демо-режим: если открыть renderer/index.html в браузере, интерфейс работает
// на сгенерированных данных. В Electron этот файл ничего не делает — там есть настоящий window.control.

(() => {
  if (window.control) return;

  const APPS = [
    ['Comet', 'stepik.org'],
    ['Visual Studio Code', 'main.js — control'],
    ['Adobe Acrobat', 'Example.pdf'],
    ['ZCode', 'control — ZCode'],
    ['Telegram', 'Telegram'],
    ['Excel', 'Отчёт.xlsx — Excel'],
    ['Проводник', 'control'],
    ['Spotify', 'Spotify'],
    ['Slack', 'Slack — #general'],
    ['Figma', 'Control — трекер времени'],
    ['Word', 'Техническое задание.docx — Word'],
    ['Терминал', 'node — Терминал']
  ];
  const PALETTE = ['#f0607e', '#f08a5d', '#e9c35a', '#a8d45c', '#55cf83', '#3fcfb0', '#4cc3e9', '#5aa6f0', '#7a8cf8', '#b184f5', '#e07df0', '#f072c4'];
  // Пулы с весами: [индекс приложения, вес]
  const WORK = [[0, 5], [1, 5], [2, 4], [3, 3], [4, 2], [5, 2], [8, 1], [9, 1], [10, 2], [11, 1]];
  const EVENING = [[0, 5], [3, 1], [4, 3], [6, 1], [7, 4], [8, 2]];
  const DAYS_TOTAL = 30;

  function pick(r, pool) {
    const sum = pool.reduce((s, [, w]) => s + w, 0);
    let x = r() * sum;
    for (const [idx, w] of pool) {
      x -= w;
      if (x <= 0) return idx;
    }
    return pool[pool.length - 1][0];
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedOf(key) {
    let h = 2166136261;
    for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  function iconOf(idx) {
    const color = PALETTE[idx % PALETTE.length];
    const letter = APPS[idx][0].slice(0, 1);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" rx="11" fill="${color}" fill-opacity="0.2"/><text x="24" y="31" font-family="Segoe UI, Arial" font-size="22" font-weight="600" fill="${color}" text-anchor="middle">${letter}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  function buildDay(key, endMinute) {
    const r = rng(seedOf(key));
    const date = new Date(`${key}T00:00:00`);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const minutes = new Int16Array(1440).fill(-1);

    let m = 9 * 60 + Math.floor(r() * 90) - 30;
    let end = Math.min(endMinute, weekend ? 13 * 60 + Math.floor(r() * 120) : 17 * 60 + Math.floor(r() * 70));
    while (m < end) {
      if (r() < 0.16) {
        m += 8 + Math.floor(r() * 55);
        continue;
      }
      const pool = m / 60 >= 19 ? EVENING : WORK;
      const idx = pick(r, pool);
      const len = Math.min(end - m, 2 + Math.floor(Math.pow(r(), 2.2) * 70));
      for (let i = 0; i < len; i++) minutes[m + i] = idx;
      m += len;
    }
    if (!weekend && r() < 0.6) {
      let e = 20 * 60 + Math.floor(r() * 60);
      const eEnd = Math.min(endMinute, 22 * 60 + Math.floor(r() * 90));
      while (e < eEnd) {
        const idx = pick(r, EVENING);
        const len = Math.min(eEnd - e, 3 + Math.floor(Math.pow(r(), 2) * 50));
        for (let i = 0; i < len; i++) minutes[e + i] = idx;
        e += len;
      }
    }

    const runs = [];
    const seconds = new Map();
    let total = 0;
    let switches = 0;
    let prev = -2;
    for (let i = 0; i < 1440; i++) {
      const idx = minutes[i];
      if (idx < 0) {
        prev = -2;
        continue;
      }
      seconds.set(idx, (seconds.get(idx) || 0) + 60);
      total += 60;
      if (idx !== prev) switches++;
      prev = idx;
      const last = runs[runs.length - 1];
      if (last && last[2] === idx && last[0] + last[1] === i) last[1]++;
      else runs.push([i, 1, idx]);
    }
    return { date: key, total, switches, seconds: [...seconds], runs };
  }

  const now = () => new Date();
  const todayKey = () => dateKey(now());
  const todayMinute = () => {
    const d = now();
    return d.getHours() * 60 + d.getMinutes();
  };

  function allDays() {
    const days = [];
    const today = todayKey();
    for (let i = DAYS_TOTAL - 1; i >= 0; i--) {
      const d = now();
      d.setDate(d.getDate() - i);
      const key = dateKey(d);
      const day = buildDay(key, key === today ? todayMinute() : 1440);
      if (day.total || key === today) days.push(day);
    }
    return days;
  }

  // Живой день хранится отдельно и растёт каждую секунду, пока открыта страница.
  const live = {
    paused: false,
    pausedAt: null,
    currentIdx: 0,
    since: Date.now(),
    todaySeconds: 0,
    switches: 0,
    minuteIdx: todayMinute(),
    minuteSeconds: 0,
    minuteIdxApp: 0,
    day: null
  };

  // Добавленные пользователем исключения и «проигрываемое» состояние карточки:
  // index.html#status=system|self|idle|paused показывает, как выглядит карточка «Сейчас».
  const params = new URLSearchParams(location.hash.slice(1));
  const forcedStatus = params.get('status');
  const pageStart = Date.now();
  const ignoredByUser = [];
  const isIgnored = (idx) => ignoredByUser.includes(APPS[idx][0]);

  function tickDay() {
    const key = todayKey();
    if (!live.day || live.day.date !== key) {
      live.day = buildDay(key, todayMinute());
      live.day.tasks = [];
      live.todaySeconds = live.day.total;
      live.switches = live.day.switches;
    }
  }

  const listeners = { tick: [], minute: [] };
  const liveRng = rng(seedOf('live'));
  const emit = (name, payload) => listeners[name].forEach((cb) => cb(payload));

  setInterval(() => {
    const t = Date.now();
    tickDay();
    const minute = todayMinute();
    if (minute !== live.minuteIdx) {
      const idx = live.minuteIdxApp;
      if (live.minuteSeconds >= 15) {
        const runs = live.day.runs;
        const last = runs[runs.length - 1];
        if (last && last[0] + last[1] === live.minuteIdx && last[2] === idx) last[1]++;
        else live.day.runs.push([live.minuteIdx, 1, idx]);
      }
      live.minuteIdx = minute;
      live.minuteSeconds = 0;
      live.todaySeconds = live.day.total;
      emit('minute', {});
    }
    if (!live.paused) {
      if (t - live.since > 45_000) {
        live.currentIdx = pick(liveRng, WORK);
        live.since = t;
        live.switches++;
      }
      live.day.total++;
      if (live.taskId && !isIgnored(live.currentIdx)) {
        const row = live.day.tasks.find(([idx,id]) => idx === live.currentIdx && id === live.taskId);
        if (row) row[2]++;
        else live.day.tasks.push([live.currentIdx, live.taskId, 1]);
      }
      const sec = live.day.seconds;
      const entry = sec.find((s) => s[0] === live.currentIdx);
      if (entry) entry[1]++;
      else sec.push([live.currentIdx, 1]);
      live.todaySeconds = live.day.total;
      live.minuteIdxApp = live.currentIdx;
      live.minuteSeconds++;
    }
    emit('tick', livePayload());
  }, 1000);

  function livePayload() {
    const t = Date.now();
    const base = {
      taskId: live.taskId,
      tasks: structuredClone(live.day.tasks),
      sites: demoSites(live.day.seconds.filter(([idx]) => !isIgnored(idx))),
      status: live.paused ? 'paused' : 'active',
      supported: true,
      paused: live.paused,
      pausedAt: live.pausedAt,
      skipped: null,
      idleMs: Math.min(4000, t - live.since),
      current: live.paused ? null : { idx: live.currentIdx, name: APPS[live.currentIdx][0], title: APPS[live.currentIdx][1], since: live.since },
      today: live.day.date,
      seconds: live.day.seconds.filter(([i]) => !isIgnored(i)).map(pair => [...pair]),
      todaySeconds: live.day.seconds.reduce((t,[i,s]) => t + (isIgnored(i) ? 0 : s), 0),
      switches: live.switches,
      minute: { index: live.minuteIdx, idx: live.minuteIdxApp, seconds: live.minuteSeconds },
      now: t
    };
    if (forcedStatus === 'system' || forcedStatus === 'self') {
      return { ...base, status: 'skipped', current: null, skipped: { reason: forcedStatus, name: forcedStatus === 'system' ? params.get('name') || 'Проводник' : '' } };
    }
    if (forcedStatus === 'idle') return { ...base, status: 'idle', current: null, idleMs: 3 * 60_000 + ((t - pageStart) % 60_000) };
    if (forcedStatus === 'paused') return { ...base, status: 'paused', paused: true, pausedAt: pageStart, current: null };
    return base;
  }

  function demoSites(seconds) {
    const browser = seconds.find(([idx]) => idx === 0)?.[1] || 0;
    return ['stepik.org', 'vk.ru', 'github.com'].map((host, i) =>
      [0, host, Math.floor(browser * [0.54, 0.28, 0.16][i])]).filter(row => row[2]);
  }

  function snapshot(range, requested) {
    const today = todayKey();
    // Исключённые программы не показываются — секунды и итог пересчитываются
    const prune = (d) => {
      const seconds = d.seconds.filter(([idx]) => !isIgnored(idx));
      const runs = d.runs.filter(([, , idx]) => !isIgnored(idx));
      const sites = demoSites(seconds);
      let start = 9 * 3600;
      const sessions = sites.map(([idx, host, sec]) => {
        start += 120;
        const row = [idx, host, start, sec];
        start += sec;
        return row;
      });
      return { date: d.date, total: seconds.reduce((sum, [, sec]) => sum + sec, 0), switches: d.switches, seconds, runs, sites, sessions, tasks: structuredClone(d.tasks || []) };
    };
    const days = allDays().map((d) => (d.date === today ? live.day || d : d)).map(prune);
    const date = range === 'today' && requested || today;
    const selected = range === 'today' ? days.filter((d) => d.date === date)
      : range === 'week' ? days.slice(-7)
      : range === 'custom' ? days.filter(d => d.date >= requested.from && d.date <= requested.to)
        : days;
    const apps = {};
    for (const day of selected) {
      for (const [idx] of day.seconds) apps[idx] = { name: APPS[idx][0], icon: iconOf(idx), comet: idx === 0 };
    }
    return { range, today, date, recorded: days.map(d => d.date), days: selected.map((d) => ({ ...d, runs: d.runs.map((r) => [...r]), seconds: d.seconds.map((s) => [...s]) })), apps, generatedAt: Date.now() };
  }

  tickDay();

  const personal = { theme: 'dark', tasks: [], rules: {}, limits: {}, goal: 0, reminders: true };
  window.control = {
    getSnapshot: async (range, date) => ({ ...snapshot(range, date), personal: structuredClone(personal) }),
    personal: async (action, input) => {
      const { id, key, value, name, project } = input;
      const task = personal.tasks.find(t => t.id === id);
      if (action === 'task' && task) Object.assign(task, { name, project });
      else if (action === 'task') personal.tasks.push({ name, project, id: crypto.randomUUID() });
      if (action === 'timer') live.taskId = id;
      if (action === 'complete') { task.done = value; if (live.taskId === id) live.taskId = null; }
      if (action === 'category') personal.rules[key] = value;
      if (action === 'limit') {
        if (value) personal.limits[key] = { name, minutes: value };
        else delete personal.limits[key];
      }
      if (['theme','goal','reminders'].includes(action)) personal[action] = value;
      return { personal: structuredClone(personal), taskId: live.taskId };
    },
    exportCsv: async csv => {
      const anchor = document.createElement('a');
      anchor.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      anchor.download = 'Control.csv';
      anchor.click();
      URL.revokeObjectURL(anchor.href);
      return true;
    },
    getSettings: async () => ({
      idleMinutes: 5,
      autostart: false,
      idleChoices: [2, 5, 10, 15, 30],
      dataDir: 'C:\\Users\\Example\\AppData\\Roaming\\control-tracker\\data',
      ignored: ignoredByUser.map((name) => ({ name, label: name, removable: true }))
    }),
    setSetting: async () => true,
    ignoreApp: async (idx) => {
      const name = APPS[Number(idx)];
      if (name && !ignoredByUser.includes(name[0])) ignoredByUser.push(name[0]);
      return Boolean(name);
    },
    unignoreApp: async (name) => {
      const at = ignoredByUser.indexOf(String(name));
      if (at !== -1) ignoredByUser.splice(at, 1);
      return true;
    },
    setPaused: async (paused) => {
      live.paused = Boolean(paused);
      live.pausedAt = live.paused ? Date.now() : null;
      emit('tick', livePayload());
      return live.paused;
    },
    openDataFolder: async () => '',
    resetData: async () => true,
    // Первый «тик» отдаём сразу, как настоящий трекер
    onTick: (cb) => {
      listeners.tick.push(cb);
      cb(livePayload());
    },
    onMinute: (cb) => listeners.minute.push(cb)
  };
})();
