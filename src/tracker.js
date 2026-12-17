'use strict';

const { EventEmitter } = require('events');
const win = require('./win');
const { newDay } = require('./store');
const { processName } = require('./ignore');

function isYouTube(host) {
  return host === 'youtube.com' || host.endsWith('.youtube.com');
}

const pad = (n) => String(n).padStart(2, '0');

function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function minuteOfDay(d) {
  return d.getHours() * 60 + d.getMinutes();
}

function leadingOf(acc) {
  let idx = -1;
  let n = 0;
  for (const [appIdx, sec] of acc) {
    if (sec > n) {
      idx = appIdx;
      n = sec;
    }
  }
  return { idx, n };
}

// Раз в секунду смотрит, что сейчас на экране, и раскладывает время по приложениям.
// Точные секунды идут в итоги, а каждая минута целиком закрепляется за тем
// приложением, которое занимало в ней больше всего времени, — так рождается лента дня.
// Окна, которые считать не нужно (сам трекер, системные программы), помечаются
// статусом skipped с причиной: isExcluded возвращает null либо { reason, name }.
class Tracker extends EventEmitter {
  constructor({
    store,
    comet = null,
    now = Date.now,
    idleThresholdMs = 5 * 60_000,
    minMinuteSeconds = 15,
    flushEveryMs = 20_000,
    isExcluded = () => null
  }) {
    super();
    this.store = store;
    this.comet = comet;
    this.sample = 0;
    this.taskId = null;
    this.lastSiteSample = -1;
    this.locked = false;
    this.now = now;
    this.idleThresholdMs = idleThresholdMs;
    this.minMinuteSeconds = minMinuteSeconds;
    this.flushEveryMs = flushEveryMs;
    this.isExcluded = isExcluded;

    this.supported = process.platform === 'win32';
    this.paused = false;
    this.pausedAt = null;
    this.timer = null;
    this.day = null;
    this.lastMinute = null;
    this.minuteAcc = new Map();
    this.current = null;
    this.status = 'idle';
    this.skipped = null;
    this.idleMs = 0;
    this.lastFlush = 0;
    this.dirty = false;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stop() {
    this.sample++;
    this.comet?.stop();
    clearInterval(this.timer);
    this.timer = null;
    this.flush();
  }

  setPaused(paused) {
    this.sample++;
    if (paused) this.comet?.stop();
    this.paused = Boolean(paused);
    this.pausedAt = this.paused ? this.now() : null;
    this.current = null;
    this.skipped = null;
    this.status = this.paused ? 'paused' : 'idle';
    this.emit('tick', this.live());
  }

  setIdleThresholdMs(ms) {
    this.idleThresholdMs = ms;
  }

  reset() {
    this.taskId = null;
    this.sample++;
    this.comet?.stop();
    clearInterval(this.timer);
    this.timer = null;
    this.day = null;
    this.lastMinute = null;
    this.current = null;
    this.skipped = null;
    this.minuteAcc.clear();
    this.dirty = false;
  }

  tick() {
    const sample = ++this.sample;
    const now = this.now();
    const date = new Date(now);
    const key = dateKey(date);
    const minute = minuteOfDay(date);

    if (this.day && this.day.date !== key) {
      this.commitMinute();
      this.flush();
      this.day = null;
      this.lastMinute = null;
      this.current = null;
    }
    if (!this.day) {
      this.day = this.store.loadDay(key) || newDay(key);
      this.minuteAcc.clear();
    }

    let status = 'active';
    let fg = null;
    if (!this.supported) {
      status = 'off';
    } else if (this.paused) {
      status = 'paused';
    } else if (this.locked) {
      status = 'idle';
    } else {
      this.idleMs = win.idleMs();
      if (this.idleMs >= this.idleThresholdMs) {
        status = 'idle';
        fg = this.comet && win.foreground();
        if (fg && processName(fg.exePath) === 'comet.exe' && !this.isExcluded(fg)) {
          const reader = this.comet;
          reader.read(fg.pid, host => {
            if (sample !== this.sample || this.locked || this.paused) return;
            const count = reader === this.comet && host && isYouTube(host) && !this.isExcluded(fg);
            this.record(now, minute, count ? 'active' : 'idle', fg, count ? host : '');
          });
          return;
        }
      } else {
        fg = win.foreground();
        const exclusion = fg ? this.isExcluded(fg) : { reason: 'unknown' };
        if (!fg || exclusion) {
          status = 'skipped';
          const info = exclusion && typeof exclusion === 'object' ? exclusion : {};
          this.skipped = { reason: info.reason || 'system', name: info.name || '' };
        }
      }
    }
    this.record(now, minute, status, fg);
  }

  record(now, minute, status, fg, knownHost) {
    if (status !== 'skipped') this.skipped = null;
    this.status = status;

    if (this.lastMinute !== null && minute !== this.lastMinute) this.commitMinute();
    this.lastMinute = minute;

    if (status === 'active') {
      const idx = this.store.ensureApp(fg.exePath);
      if (!this.current || this.current.idx !== idx) {
        if (this.current) this.day.switches += 1;
        this.current = { idx, name: this.store.apps[idx].name, title: fg.title, since: now };
      } else if (fg.title) {
        this.current.title = fg.title;
      }
      this.day.total += 1;
      this.day.seconds.set(idx, (this.day.seconds.get(idx) || 0) + 1);
      if (this.taskId) {
        const row = this.day.tasks.find(([app, id]) => app === idx && id === this.taskId);
        if (row) row[2]++;
        else this.day.tasks.push([idx, this.taskId, 1]);
      }
      if (processName(fg.exePath) === 'comet.exe') {
        const day = this.day;
        const sample = this.sample;
        const current = this.current;
        current.title = '';
        const addSite = host => {
          if (!host || this.sample !== sample || this.day !== day || this.current !== current || this.paused || this.locked) return;
          const row = day.sites.find(([app, name]) => app === idx && name === host);
          if (row) row[2]++;
          else day.sites.push([idx, host, 1]);
          const second = minute * 60 + new Date(now).getSeconds();
          const last = day.sessions.at(-1);
          if (last && this.lastSiteSample === sample - 1 && last[0] === idx && last[1] === host &&
              Math.abs(last[2] + last[3] - second) <= 1) last[3]++;
          else day.sessions.push([idx, host, second, 1]);
          this.lastSiteSample = sample;
          current.title = host;
          this.dirty = true;
          if (!knownHost) this.emit('tick', this.live());
        };
        if (knownHost) addSite(knownHost);
        else this.comet?.read(fg.pid, addSite);
      }
      this.minuteAcc.set(idx, (this.minuteAcc.get(idx) || 0) + 1);
      this.dirty = true;
    } else {
      this.current = null;
    }

    if (now - this.lastFlush >= this.flushEveryMs) this.flush();
    this.emit('tick', this.live(now));
  }

  commitMinute() {
    if (this.lastMinute === null) return;
    const { idx, n } = leadingOf(this.minuteAcc);
    if (idx >= 0 && n >= this.minMinuteSeconds) {
      const runs = this.day.runs;
      const last = runs[runs.length - 1];
      if (last && last[0] + last[1] === this.lastMinute && last[2] === idx) {
        last[1] += 1;
      } else {
        runs.push([this.lastMinute, 1, idx]);
      }
      this.dirty = true;
    }
    this.minuteAcc.clear();
    this.emit('minute');
  }

  flush() {
    if (this.day && this.dirty) {
      this.store.saveDay(this.day);
      this.dirty = false;
    }
    this.store.saveRegistry();
    this.lastFlush = this.now();
  }

  live(now = this.now()) {
    const leading = leadingOf(this.minuteAcc);
    return {
      status: this.status,
      taskId: this.taskId,
      supported: this.supported,
      paused: this.paused,
      pausedAt: this.pausedAt,
      skipped: this.skipped ? { ...this.skipped } : null,
      idleMs: this.idleMs,
      current: this.current ? { ...this.current } : null,
      today: this.day ? this.day.date : null,
      todaySeconds: this.day ? this.day.total : 0,
      switches: this.day ? this.day.switches : 0,
      minute: { index: this.lastMinute, idx: leading.idx, seconds: leading.n },
      now
    };
  }
}

module.exports = { Tracker, dateKey };
