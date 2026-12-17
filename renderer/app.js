'use strict';

// Интерфейс трекера. Данные приходят из window.control (Electron) или из demo.js (просмотр в браузере).

(() => {
  const api = window.control;
  const $ = (id) => document.getElementById(id);

  const el = {
    content: $('content'),
    error: $('error'),
    live: $('live'),
    liveText: $('liveText'),
    pauseBtn: $('pauseBtn'),
    pauseLabel: $('pauseLabel'),
    ranges: [...document.querySelectorAll('.range')],
    totalLabel: $('totalLabel'),
    totalMain: $('totalMain'),
    totalSec: $('totalSec'),
    totalFacts: $('totalFacts'),
    now: $('now'),
    nowBody: $('nowBody'),
    ribbonTitle: $('ribbonTitle'),
    legend: $('legend'),
    ribbonAxis: $('ribbonAxis'),
    ribbonHost: $('ribbonHost'),
    hours: $('hours'),
    hourLabels: $('hourLabels'),
    hoursHint: $('hoursHint'),
    apps: $('apps'),
    appsHint: $('appsHint'),
    tooltip: $('tooltip'),
    settingsBtn: $('settingsBtn'),
    settings: $('settings'),
    scrim: $('scrim'),
    settingsClose: $('settingsClose'),
    autostart: $('autostart'),
    idleMinutes: $('idleMinutes'),
    dataPath: $('dataPath'),
    openData: $('openData'),
    ignoredChips: $('ignoredChips'),
    resetBtn: $('resetBtn'),
    resetConfirm: $('resetConfirm'),
    resetYes: $('resetYes'),
    resetNo: $('resetNo')
  };

  const state = {
    range: 'today',
    date: null,
    snapshot: null,
    live: null,
    runsByDate: {},
    appsExpanded: false,
    focusApp: null
  };

  const STATUS_TEXT = {
    active: 'Учёт включён',
    idle: 'Нет активности',
    paused: 'Пауза',
    skipped: 'Окно исключено',
    off: 'Недоступно'
  };

  const AWAY_TEXT = {
    idle: ['i-cup', 'Вы отошли', 'Без движений мыши и клавиатуры'],
    paused: ['i-pause', 'Пауза', 'Учёт приостановлен'],
    off: ['i-clock', 'Отслеживание недоступно', 'Работает только на Windows'],
    active: ['i-clock', 'Ожидание', '']
  };

  // Что показать в карточке, когда окно на экране есть, но оно не учитывается
  function skippedView(skipped) {
    if (skipped && skipped.reason === 'system') {
      return ['i-eye-off', skipped.name || 'Системное окно', 'Время не учитывается'];
    }
    if (skipped && skipped.reason === 'unknown') {
      return ['i-eye-off', 'Окно не определилось', 'Попробую ещё раз через секунду'];
    }
    return ['i-eye-off', 'Открыт Control', 'Control не записывает сам себя'];
  }

  const RIBBON_H = 52;
  const APPS_LIMIT = 10;
  const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  /* ── Утилиты ─────────────────────────────────────────────────── */

  const pad2 = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const colorOf = (idx) => `var(--c${(idx % 12) + 1})`;

  function plural(n, one, few, many) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function dateKey(d) {
    return `${String(d.getFullYear()).padStart(4,'0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseKey(key) {
    return new Date(key + 'T12:00:00');
  }

  function shiftKey(key, days) {
    const d = parseKey(key);
    d.setDate(d.getDate() + days);
    return dateKey(d);
  }

  function fmtClock(min) {
    return `${Math.floor(min / 60)}:${pad2(min % 60)}`;
  }

  function splitDuration(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    let main;
    if (h) main = m ? `${h} ч ${m} мин` : `${h} ч`;
    else if (m) main = `${m} мин`;
    else main = '0 мин';
    return { main, sec: s, onlySeconds: !h && !m };
  }

  function fmtDuration(sec) {
    const p = splitDuration(sec);
    return p.onlySeconds ? `${p.sec} с` : p.main;
  }

  function dayLabel(key, todayKey) {
    if (key === todayKey) return 'Сегодня';
    if (key === shiftKey(todayKey, -1)) return 'Вчера';
    const d = parseKey(key);
    return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }

  function appName(idx) {
    const app = state.snapshot && state.snapshot.apps[idx];
    return app ? app.name : 'Неизвестно';
  }

  function iconHtml(idx, size) {
    const app = state.snapshot && state.snapshot.apps[idx];
    if (app && app.icon) {
      const img = (src, cls) => `<img class="${cls}" src="${src}" width="${size}" height="${size}" alt="" draggable="false">`;
      return app.lightIcon ? img(app.icon, 'icon-dark') + img(app.lightIcon, 'icon-light') : img(app.icon, '');
    }
    return `<span class="glyph" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.5)}px;background:${colorOf(idx)};color:var(--bg)">${esc(appName(idx).slice(0, 1).toUpperCase())}</span>`;
  }

  function removeButton(idx) {
    const label = 'Убрать «' + esc(appName(idx)) + '» из статистики';
    return '<button class="row-action" data-ignore="' + idx + '" title="' + label +
      '" aria-label="' + label + '"><svg class="icon"><use href="#i-trash"/></svg></button>';
  }

  /* ── Агрегация ───────────────────────────────────────────────── */

  function aggregate(days) {
    const perApp = new Map();
    const perSite = new Map();
    const perHour = new Array(24).fill(0);
    let total = 0;
    let switches = 0;
    let longest = null;
    let busiest = null;

    for (const day of days) {
      total += day.total;
      for (const [, host, sec] of day.sites || []) perSite.set(host, (perSite.get(host) || 0) + sec);
      switches += day.switches;
      if (!busiest || day.total > busiest.total) busiest = { date: day.date, total: day.total };
      for (const [idx, sec] of day.seconds) perApp.set(idx, (perApp.get(idx) || 0) + sec);
      for (const [start, len, idx] of day.runs) {
        let m = start;
        let left = len;
        while (left > 0) {
          const h = Math.floor(m / 60);
          const take = Math.min(left, (h + 1) * 60 - m);
          perHour[h] += take;
          m += take;
          left -= take;
        }
        if (!longest || len > longest.len) longest = { idx, len };
      }
    }

    const latest = days[days.length - 1];
    return {
      total,
      switches,
      perApp,
      perSite,
      perHour,
      longest,
      busiest,
      dayCount: days.length,
      firstMinute: latest && latest.runs.length ? latest.runs[0][0] : null
    };
  }

  function renderTotal(total) {
    const parts = splitDuration(total);
    el.totalMain.textContent = parts.onlySeconds ? parts.sec + ' с' : parts.main;
    el.totalSec.hidden = parts.onlySeconds || !parts.sec;
    el.totalSec.textContent = parts.sec + ' с';
  }

  /* ── Лента ───────────────────────────────────────────────────── */

  function renderAxis() {
    el.ribbonAxis.innerHTML = Array.from({ length: 9 }, (_, i) => `<span style="left:${(i / 8) * 100}%">${pad2(i * 3)}</span>`).join('');
  }

  function ribbonHtml(date, runs, { partial = false, cursor = false, empty = '' } = {}) {
    const grid = Array.from({ length: 23 }, (_, i) => (i + 1) * 60)
      .map((x) => `<path d="M${x} 0V${RIBBON_H}" stroke="rgba(255,255,255,${x % 360 === 0 ? 0.075 : 0.035})"/>`)
      .join('');
    const rects = runs
      .map(([start, len, idx]) => `<rect class="run" data-app="${idx}" x="${start}" y="0" width="${len}" height="${RIBBON_H}" style="fill:${colorOf(idx)}"/>`)
      .join('');
    const partialRect = partial
      ? `<rect class="run partial" data-app="-1" x="0" y="0" width="0" height="${RIBBON_H}" style="fill:transparent"/>`
      : '';
    return `<div class="ribbon" data-date="${esc(date)}"><svg viewBox="0 0 1440 ${RIBBON_H}" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width="1440" height="${RIBBON_H}" fill="var(--track)"/>${grid}${rects}${partialRect}</svg>${cursor ? '<div class="now-cursor"></div>' : ''}${empty ? `<div class="ribbon-empty">${esc(empty)}</div>` : ''}</div>`;
  }

  function renderRibbon() {
    const snap = state.snapshot;
    state.runsByDate = {};

    if (!['today', 'week'].includes(state.range)) return renderDaysChart(snap);

    if (state.range === 'today') {
      const day = snap.days[0];
      const current = snap.date === snap.today;
      const runs = day ? day.runs : [];
      state.runsByDate[snap.date] = runs;
      const isEmpty = !runs.length;
      el.ribbonAxis.hidden = false;
      el.ribbonHost.innerHTML = ribbonHtml(snap.date, runs, {
        partial: current,
        cursor: current,
        empty: isEmpty ? day ? 'Нет полных минут активности' : 'За этот день нет записей' : ''
      });
      applyFocus();
      return;
    }

    const byDate = new Map(snap.days.map((d) => [d.date, d]));
    let html = '';
    for (let i = 0; i < 7; i++) {
      const key = shiftKey(snap.today, -i);
      const day = byDate.get(key);
      const runs = day ? day.runs : [];
      const isToday = i === 0;
      state.runsByDate[key] = runs;
      html += `<div role="button" tabindex="0" class="ribbon-row${isToday ? ' is-today' : ''}" data-date="${key}">
        <span class="day-label">${dayLabel(key, snap.today)}</span>
        ${ribbonHtml(key, runs, { partial: isToday, cursor: isToday })}
        <span class="day-total">${day && day.total ? fmtDuration(day.total) : '—'}</span>
      </div>`;
    }
    el.ribbonAxis.hidden = false;
    el.ribbonHost.innerHTML = html;
    applyFocus();
  }

  function renderDaysChart(snap) {
    const days = snap.days.filter((d) => d.total > 0);
    el.ribbonAxis.hidden = true;
    if (!days.length) {
      el.ribbonHost.innerHTML = '<div class="empty">Данных пока нет. Начните работать, и здесь появится график по дням.</div>';
      return;
    }
    const max = Math.max(...days.map((d) => d.total));
    const bars = days
      .map((d, i) => {
        const first = i === 0;
        const last = i === days.length - 1;
        const label = first || last ? `<span class="day-lbl">${dayLabel(d.date, snap.today)}</span>` : '';
        return `<div class="day-col${first ? ' is-first' : ''}${last ? ' is-last' : ''}">
          <div role="button" tabindex="0" aria-label="${dayLabel(d.date, snap.today)}" class="day-bar" style="height:${Math.max(1.5, (d.total / max) * 100)}%" data-date="${d.date}" data-total="${d.total}"></div>${label}
        </div>`;
      })
      .join('');
    el.ribbonHost.innerHTML = `<div class="days-scroll"><div class="days-chart" style="min-width:${days.length * 7}px">${bars}</div></div>`;
  }

  /* ── Часы, приложения, легенда ───────────────────────────────── */

  function renderHours(agg) {
    const nowHour = state.range === 'today' && !state.date && state.live ? new Date(state.live.now).getHours() : -1;
    // За период показываем среднее на день, чтобы шкала оставалась сопоставимой с сегодняшней
    const scale = state.range === 'today' ? 1 : Math.max(1, agg.dayCount);
    el.hours.innerHTML = agg.perHour
      .map((mins, h) => `<div class="hour-bar${h === nowHour ? ' is-now' : ''}" style="height:${Math.max(1.5, (Math.min(60, mins / scale) / 60) * 100)}%" data-hour="${h}" data-mins="${Math.round(mins / scale)}"></div>`)
      .join('');
    el.hourLabels.innerHTML = agg.perHour.map((_, h) => `<span>${h % 3 === 0 ? h : ''}</span>`).join('');
  }

  function exactTime(sec) {
    return fmtDuration(sec) + (sec >= 60 && sec % 60 ? ' ' + sec % 60 + ' с' : '');
  }

  function siteIconHtml(host) {
    const icon = state.snapshot?.siteIcons?.[host];
    return icon ? '<img class="site-icon" src="' + esc(icon) + '" alt="" draggable="false">' :
      '<span class="site-icon site-fallback" aria-hidden="true">' + esc(host.charAt(0).toUpperCase()) + '</span>';
  }

  function renderSites(agg) {
    let total = 0;
    for (const [idx, sec] of agg.perApp) {
      if (state.snapshot.apps[idx]?.comet) total += sec;
    }
    $('sitesPanel').hidden = !total;
    if (!total) return;
    $('sitesTime').textContent = exactTime(total);
    let unknown = total;
    $('sites').innerHTML = [...agg.perSite].sort((a, b) => b[1] - a[1]).map(([host, sec]) => {
      unknown -= sec;
      return '<li><button class="site-link" data-host="' + esc(host) + '" title="Сеансы · ' + esc(host) + '">' +
        siteIconHtml(host) + '<span>' + esc(host) + '</span></button><b>' + exactTime(sec) +
        '</b><progress value="' + sec + '" max="' + total + '"></progress></li>';
    }).join('');
    $('noDomain').hidden = unknown <= 0;
    $('noDomain').textContent = 'Без данных о сайте · ' + exactTime(unknown);
  }

  function renderApps(agg) {
    const query = $("search").value.trim().toLowerCase();
    const list = [...agg.perApp].filter(([idx]) => appName(idx).toLowerCase().includes(query)).sort((a, b) => b[1] - a[1]);
    if (!list.length) {
      el.apps.innerHTML = `<li class="empty">${query ? 'Нет совпадений' : 'Нет записей за выбранный период'}</li>`;
      return;
    }
    const top = agg.total;
    const limit = state.appsExpanded ? list.length : APPS_LIMIT;
    const rows = list.slice(0, limit).map(([idx, sec], i) => {
      const share = top ? (sec / top) * 100 : 0;
      const pct = agg.total ? Math.round((sec / agg.total) * 100) : 0;
      return `<li class="app-row" data-app="${idx}">
        <span class="app-rank">${i + 1}</span>
        <span class="app-icon">${iconHtml(idx, 24)}</span>
        <span class="app-name" title="${esc(appName(idx))}">${esc(appName(idx))}</span>
        <span class="app-time">${exactTime(sec)}</span>
        <span class="app-pct">${pct || '&lt;1'}%</span>
        ${removeButton(idx)}
        <span class="app-share"><i style="width:${share.toFixed(1)}%;background:${colorOf(idx)}"></i></span>
      </li>`;
    });
    if (list.length > APPS_LIMIT) {
      const hiddenCount = list.length - APPS_LIMIT;
      rows.push(`<li><button class="apps-more" id="appsMore" aria-expanded="${state.appsExpanded}">
        <span>${state.appsExpanded ? 'Свернуть' : `Ещё ${hiddenCount} ${plural(hiddenCount, 'приложение', 'приложения', 'приложений')}`}</span>
        <svg class="icon"><use href="#i-expand"/></svg>
      </button></li>`);
    }
    el.apps.innerHTML = rows.join('');
  }

  function renderLegend(agg) {
    if (!['today', 'week'].includes(state.range)) {
      el.legend.innerHTML = '';
      return;
    }
    const list = [...agg.perApp].sort((a, b) => b[1] - a[1]).slice(0, 5);
    el.legend.innerHTML = list
      .map(([idx]) => `<span class="legend-item" data-app="${idx}"><i style="background:${colorOf(idx)}"></i>${esc(appName(idx))}</span>`)
      .join('');
  }

  function renderFacts(agg) {
    const facts = [];
    const today = state.snapshot.today;
    if (state.range === 'today') {
      facts.push(`<b>${agg.switches}</b> ${plural(agg.switches, 'переключение', 'переключения', 'переключений')}`);
      if (agg.firstMinute !== null) facts.push(`начало в <b>${fmtClock(agg.firstMinute)}</b>`);
      el.totalFacts.title = agg.longest ? 'Самый длинный отрезок ленты · ' + fmtDuration(agg.longest.len * 60) : '';
    } else {
      el.totalFacts.title = '';
      facts.push(`<b>${agg.dayCount}</b> ${plural(agg.dayCount, 'день', 'дня', 'дней')}`);
      if (agg.dayCount) facts.push(`в среднем <b>${fmtDuration(agg.total / agg.dayCount)}</b> в день`);
      if (agg.busiest) facts.push(`рекорд <b>${fmtDuration(agg.busiest.total)}</b>, ${dayLabel(agg.busiest.date, today)}`);
    }
    el.totalFacts.innerHTML = facts.map((f) => `<span>${f}</span>`).join('');
  }

  function renderTitles(agg) {
    const isToday = state.range === 'today';
    el.totalLabel.textContent = 'Активное время';
    el.ribbonTitle.textContent = isToday ? 'Лента дня' : state.range === 'week' ? 'Ленты дней' : 'По дням';
    el.hoursHint.textContent = isToday ? 'минут активности' : 'в среднем за день';
    const n = agg.perApp.size;
    el.appsHint.textContent = n ? `${n} ${plural(n, 'приложение', 'приложения', 'приложений')}` : '';
  }

  /* ── Живые данные ────────────────────────────────────────────── */

  const nowRefs = {};

  function buildNowCard() {
    el.nowBody.innerHTML = '<div class="now-icon"><svg class="icon"><use href="#i-clock"/></svg></div><div class="now-text"><div class="now-app">Смотрю, что открыто</div><div class="now-sub" hidden></div></div><div class="now-timer" hidden></div>';
    nowRefs.icon = el.nowBody.querySelector('.now-icon');
    nowRefs.app = el.nowBody.querySelector('.now-app');
    nowRefs.sub = el.nowBody.querySelector('.now-sub');
    nowRefs.timer = el.nowBody.querySelector('.now-timer');
    nowRefs.key = null;
  }

  function renderSummary(agg) {
    const history = state.range === 'today' && state.date;
    el.now.querySelector('.eyebrow').textContent = history ? 'Больше всего времени' : 'Сейчас';
    if (!history) return;
    const top = [...agg.perApp].sort((a, b) => b[1] - a[1])[0];
    nowRefs.icon.innerHTML = top ? iconHtml(top[0], 40) : '<svg class="icon"><use href="#i-clock"/></svg>';
    nowRefs.app.textContent = top ? appName(top[0]) : 'Нет активности';
    nowRefs.sub.hidden = false;
    nowRefs.sub.textContent = top ? Math.round(top[1] / agg.total * 100) + '% активного времени' : 'Выберите другой день в календаре';
    nowRefs.timer.hidden = !top;
    nowRefs.timer.textContent = top ? fmtDuration(top[1]) : '';
  }

  function renderNow(live) {
    const cur = live.status === 'active' ? live.current : null;
    const skip = live.status === 'skipped' ? skippedView(live.skipped) : null;
    const key = `${live.status}:${cur ? cur.idx : ''}:${skip ? skip[1] : ''}`;
    if (key !== nowRefs.key) {
      nowRefs.key = key;
      if (cur) {
        nowRefs.icon.innerHTML = iconHtml(cur.idx, 40);
      } else {
        const [icon] = skip || AWAY_TEXT[live.status] || AWAY_TEXT.idle;
        nowRefs.icon.innerHTML = `<svg class="icon"><use href="#${icon}"/></svg>`;
      }
    }
    if (cur) {
      nowRefs.app.textContent = cur.name;
      nowRefs.sub.textContent = cur.title || '';
      nowRefs.sub.hidden = !cur.title;
      nowRefs.timer.hidden = false;
      nowRefs.timer.textContent = fmtDuration((live.now - cur.since) / 1000);
      return;
    }
    const [, app, sub] = skip || AWAY_TEXT[live.status] || AWAY_TEXT.idle;
    nowRefs.app.textContent = app;
    nowRefs.sub.textContent = sub;
    nowRefs.sub.hidden = !sub;
    let timer = 0;
    if (live.status === 'idle') timer = live.idleMs / 1000;
    else if (live.status === 'paused' && live.pausedAt) timer = (live.now - live.pausedAt) / 1000;
    nowRefs.timer.hidden = !timer;
    nowRefs.timer.textContent = fmtDuration(timer);
  }

  function updatePartial() {
    const live = state.live;
    if (!live) return;
    const partial = el.ribbonHost.querySelector('.partial');
    const m = live.minute;
    if (partial) {
      const visible = m.idx >= 0 && m.seconds > 0 && live.today === partial.closest('.ribbon').dataset.date;
      partial.setAttribute('x', m.index);
      partial.setAttribute('width', visible ? (m.seconds / 60).toFixed(3) : '0');
      if (visible) partial.style.fill = colorOf(m.idx);
    }
    const cursor = el.ribbonHost.querySelector('.now-cursor');
    if (cursor && live.today === cursor.closest('.ribbon').dataset.date) {
      const d = new Date(live.now);
      const frac = (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440;
      cursor.style.left = `${(frac * 100).toFixed(3)}%`;
    }
    const todayTotal = el.ribbonHost.querySelector('.ribbon-row.is-today .day-total');
    if (todayTotal) todayTotal.textContent = live.todaySeconds ? fmtDuration(live.todaySeconds) : '—';
  }

  function renderLive() {
    const live = state.live;
    if (!live) return;
    el.live.dataset.status = live.status;
    el.liveText.textContent = STATUS_TEXT[live.status] || live.status;
    el.pauseLabel.textContent = live.paused ? 'Продолжить' : 'Пауза';
    el.pauseBtn.querySelector('use').setAttribute('href', live.paused ? '#i-play' : '#i-pause');
    const history = state.range === 'today' && state.date;
    el.now.dataset.status = history ? 'history' : live.status;

    if (!history) renderNow(live);
    updatePartial();
  }

  /* ── Связь «приложение ↔ лента» ──────────────────────────────── */

  function setFocus(idx) {
    state.focusApp = idx;
    for (const ribbon of el.ribbonHost.querySelectorAll('.ribbon')) {
      if (idx === null) ribbon.removeAttribute('data-focus');
      else ribbon.setAttribute('data-focus', String(idx));
      for (const rect of ribbon.querySelectorAll('.run')) {
        rect.classList.toggle('is-focus', idx !== null && rect.dataset.app === String(idx));
      }
    }
  }

  const applyFocus = () => setFocus(state.focusApp);

  /* ── Подсказки ───────────────────────────────────────────────── */

  function showTooltip(html, x, y) {
    el.tooltip.innerHTML = html;
    el.tooltip.hidden = false;
    const r = el.tooltip.getBoundingClientRect();
    let left = x + 14;
    let top = y - r.height - 12;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top < 8) top = y + 18;
    el.tooltip.style.left = `${Math.max(8, left)}px`;
    el.tooltip.style.top = `${top}px`;
  }

  const hideTooltip = () => { el.tooltip.hidden = true; };

  function bindTooltips() {
    el.ribbonHost.addEventListener('pointermove', (e) => {
      const ribbon = e.target.closest('.ribbon');
      if (e.target.closest('.day-bar')) return;
      if (!ribbon) return hideTooltip();
      const rect = ribbon.querySelector('svg').getBoundingClientRect();
      const minute = ((e.clientX - rect.left) / rect.width) * 1440;
      if (minute < 0 || minute > 1440) return hideTooltip();
      let hit = (state.runsByDate[ribbon.dataset.date] || []).find(([s, l]) => minute >= s && minute < s + l);
      const live = state.live;
      if (!hit && ribbon.querySelector('.partial') && live && live.today === ribbon.dataset.date && live.minute.idx >= 0
        && minute >= live.minute.index && minute < live.minute.index + 1) {
        hit = [live.minute.index, live.minute.seconds / 60, live.minute.idx];
      }
      if (!hit) return hideTooltip();
      const [start, len, idx] = hit;
      showTooltip(`<div class="tt-title">${esc(appName(idx))}</div><div class="tt-sub">${fmtClock(start)} – ${fmtClock(Math.ceil(start + len))} · ${fmtDuration(len * 60)}</div>`, e.clientX, e.clientY);
    });
    el.ribbonHost.addEventListener('pointerleave', hideTooltip);

    el.hours.addEventListener('pointerover', (e) => {
      const bar = e.target.closest('.hour-bar');
      if (!bar) return;
      const h = Number(bar.dataset.hour);
      showTooltip(`<div class="tt-title">${h}:00 – ${h + 1}:00</div><div class="tt-sub">${fmtDuration(Number(bar.dataset.mins) * 60)} ${state.range === 'today' ? 'за экраном' : 'в среднем за день'}</div>`, e.clientX, e.clientY);
    });
    el.hours.addEventListener('pointerleave', hideTooltip);

    el.ribbonHost.addEventListener('pointerover', (e) => {
      const bar = e.target.closest('.day-bar');
      if (!bar) return;
      showTooltip(`<div class="tt-title">${dayLabel(bar.dataset.date, state.snapshot.today)}</div><div class="tt-sub">${fmtDuration(Number(bar.dataset.total))}</div>`, e.clientX, e.clientY);
    });

    el.content.addEventListener('scroll', hideTooltip, { passive: true });
    window.addEventListener('resize', hideTooltip);
  }

  /* ── Настройки ───────────────────────────────────────────────── */

  function setSettingsOpen(open) {
    el.settings.hidden = !open;
    el.scrim.hidden = !open;
    el.settingsBtn.setAttribute('aria-expanded', String(open));
    el.resetConfirm.hidden = true;
    el.resetBtn.hidden = false;
  }

  async function openSettings() {
    try {
      const s = await api.getSettings();
      el.autostart.checked = Boolean(s.autostart);
      $('cometSites').checked = s.cometSites !== false;
      el.dataPath.textContent = s.dataDir || '';
      el.dataPath.title = s.dataDir || '';
      const current = Number(s.idleMinutes);
      el.idleMinutes.innerHTML = (s.idleChoices || [current])
        .map((n) => `<option value="${n}"${n === current ? ' selected' : ''}>${n} мин</option>`)
        .join('');
      renderIgnored(s.ignored || []);
    } catch (err) {
      el.error.hidden = false;
      el.error.textContent = `Не удалось прочитать настройки: ${err.message}`;
    }
    setSettingsOpen(true);
  }

  // Системные программы показываем без возможности убрать, добавленные вручную — с крестиком
  function renderIgnored(list) {
    el.ignoredChips.innerHTML = list.map((item) => {
      const remove = item.removable
        ? `<button class="chip-x" data-unignore="${esc(item.name)}" aria-label="Снова учитывать ${esc(item.label)}"><svg class="icon"><use href="#i-x"/></svg></button>`
        : '';
      return `<span class="chip">${esc(item.label)}${remove}</span>`;
    }).join('');
  }

  function bindSettings() {
    el.settingsBtn.addEventListener('click', () => (el.settings.hidden ? openSettings() : setSettingsOpen(false)));
    el.settingsClose.addEventListener('click', () => setSettingsOpen(false));
    el.scrim.addEventListener('click', () => setSettingsOpen(false));
    el.autostart.addEventListener('change', () => api.setSetting('autostart', el.autostart.checked));
    $('cometSites').onchange = () => api.setSetting('cometSites', $('cometSites').checked);
    el.idleMinutes.addEventListener('change', () => api.setSetting('idleMinutes', Number(el.idleMinutes.value)));
    el.openData.addEventListener('click', () => api.openDataFolder());
    el.ignoredChips.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-unignore]');
      if (!btn) return;
      await api.unignoreApp(btn.dataset.unignore);
      setFocus(null);
      await openSettings();
      await refresh();
    });
    el.resetBtn.addEventListener('click', () => {
      el.resetBtn.hidden = true;
      el.resetConfirm.hidden = false;
      el.resetYes.focus();
    });
    el.resetNo.addEventListener('click', () => {
      el.resetConfirm.hidden = true;
      el.resetBtn.hidden = false;
    });
    el.resetYes.addEventListener('click', async () => {
      await api.resetData();
      setSettingsOpen(false);
      navigate('today', todayKey());
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.settings.hidden) setSettingsOpen(false);
    });
  }

  /* ── Обновление ──────────────────────────────────────────────── */

  let refreshSeq = 0;

  async function refresh(animate = false) {
    const seq = ++refreshSeq;
    try {
      const snap = await api.getSnapshot(state.range, state.range === 'custom' ? state.interval : state.date);
      if (seq !== refreshSeq) return;
      state.snapshot = snap;
      if (snap.live && (!state.live || snap.live.now >= state.live.now)) state.live = snap.live;
      nowRefs.key = null;
      renderNavigation();
      el.error.hidden = true;
      const agg = aggregate(snap.days);
      state.agg = agg;
      renderTotal(agg.total);
      renderSummary(agg);
      renderTitles(agg);
      renderFacts(agg);
      renderRibbon();
      renderHours(agg);
      renderSites(agg);
      renderApps(agg);
      renderLegend(agg);
      personal.snapshot(snap);
      if (animate) {
        el.content.classList.remove('is-entering');
        void el.content.offsetWidth;
        el.content.classList.add('is-entering');
      }
      renderLive();
    } catch (err) {
      if (seq !== refreshSeq) return;
      el.error.hidden = false;
      el.error.textContent = `Не удалось прочитать данные: ${err.message}`;
    }
  }

  function onTick(live) {
    state.live = live;
    renderLive();
    const snap = state.snapshot;
    if (!snap || snap.range !== state.range) return;
    if (live.today !== snap.today) {
      if (!rolling) {
        rolling = true;
        refresh().finally(() => { rolling = false; });
      }
      return;
    }
    if ((state.range === 'today' && state.date) || (state.range === 'custom' && state.interval.to !== live.today)) {
      if (['tasks', 'goals'].includes($('content').dataset.page)) personal.render();
      return;
    }
    const day = snap.days.at(-1)?.date === live.today ? snap.days.at(-1) : null;
    if (day && live.tasks) day.tasks = live.tasks;
    if (day && live.session && day.sessions) {
      const prev = day.sessions.at(-1);
      const row = live.session;
      if (prev && prev[0] === row[0] && prev[1] === row[1] && prev[2] === row[2]) prev[3] = row[3];
      else day.sessions.push(row);
    }
    const updateSites = day && live.sites && live.current && snap.apps[live.current.idx]?.comet;
    if (updateSites) {
      if (live.siteIcon && live.session) (snap.siteIcons ??= {})[live.session[1]] = live.siteIcon;
      const { perSite } = state.agg;
      for (const [, host, sec] of day.sites || []) {
        const remaining = perSite.get(host) - sec;
        if (remaining > 0) perSite.set(host, remaining);
        else perSite.delete(host);
      }
      day.sites = live.sites;
      for (const [, host, sec] of day.sites) perSite.set(host, (perSite.get(host) || 0) + sec);
    }
    if ((day?.total || 0) === live.todaySeconds) {
      if (updateSites && !document.hidden) renderSites(state.agg);
      if (updateSites || (live.taskId && $('content').dataset.page === 'tasks') || $('content').dataset.page === 'goals') personal.render();
      return;
    }
    if (!day || live.todaySeconds < day.total || live.seconds.length !== day.seconds.length || live.seconds.some(([idx]) => !snap.apps[idx])) {
      if (!rolling) {
        rolling = true;
        refresh().finally(() => { rolling = false; });
      }
      return;
    }
    // Обновляем только сегодняшний вклад, без повторного обхода всей истории.
    const agg = state.agg;
    agg.total += live.todaySeconds - day.total;
    agg.switches += live.switches - day.switches;
    for (const [idx, sec] of day.seconds) agg.perApp.set(idx, agg.perApp.get(idx) - sec);
    for (const [idx, sec] of live.seconds) agg.perApp.set(idx, (agg.perApp.get(idx) || 0) + sec);
    if (!agg.busiest || live.todaySeconds > agg.busiest.total) agg.busiest = { date: live.today, total: live.todaySeconds };
    Object.assign(day, { total: live.todaySeconds, seconds: live.seconds, switches: live.switches });
    renderTotal(agg.total);
    renderFacts(agg);
    if (updateSites && !document.hidden) renderSites(agg);
    if (!document.hidden) renderApps(agg);
    personal.render();
  }

  let rolling = false;
  let month;
  const todayKey = () => state.live?.today || dateKey(new Date());
  const selectedKey = () => state.date || todayKey();

  function renderNavigation() {
    const daily = state.range === 'today';
    const key = selectedKey();
    document.querySelector('.date-nav').hidden = !daily;
    $('periodTitle').hidden = daily;
    const short = key => parseKey(key).toLocaleDateString('ru-RU');
    $('periodTitle').textContent = state.range === 'custom'
      ? short(state.interval.from) + ' — ' + short(state.interval.to)
      : { week: 'Последние 7 дней', month: 'Последние 30 дней', all: 'Всё время' }[state.range] || '';
    $('dateText').textContent = parseKey(key).toLocaleDateString('ru-RU', {
      weekday: 'short', day: 'numeric', month: 'long', year: 'numeric'
    }).replace(/\sг\.$/, '');
    $('next').disabled = $('today').disabled = key >= todayKey();
    $('prev').disabled = key <= '0001-01-01';
    for (const btn of el.ranges) {
      const active = btn.dataset.range === state.range;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
  }

  function navigate(range, key = selectedKey()) {
    if (key > todayKey() || key < '0001-01-01') return;
    $('calendar').hidePopover();
    state.date = key === todayKey() ? null : key;
    state.range = range;
    state.appsExpanded = false;
    state.focusApp = null;
    $('search').value = '';
    hideTooltip();
    el.content.scrollTop = 0;
    renderNavigation();
    refresh(true);
  }

  function drawMonth() {
    const first = parseKey(month);
    $('monthName').textContent = first.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    $('nextMonth').disabled = month.slice(0,7) >= todayKey().slice(0,7);
    $('backMonth').disabled = month === '0001-01-01';
    const recorded = new Set(state.snapshot?.recorded);
    let html = [...WEEKDAYS.slice(1), WEEKDAYS[0]].map(d => '<span>' + d + '</span>').join('');
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) html += '<span></span>';
    for (let key = month; key.slice(0,7) === month.slice(0,7); key = shiftKey(key, 1)) {
      html += '<button data-key="' + key + '" class="' + (recorded.has(key) ? 'recorded' : '') +
        '" aria-pressed="' + (key === selectedKey()) + '" ' + (key > todayKey() ? 'disabled' : '') +
        '>' + Number(key.slice(-2)) + '</button>';
    }
    $('dates').innerHTML = html;
  }

  function bindEvents() {
    $('sites').onclick = e => {
      const button = e.target.closest('[data-host]');
      if (button) personal.report('session', button.dataset.host);
    };
    for (const btn of el.ranges) {
      if (btn.dataset.range !== 'custom') btn.onclick = () => navigate(btn.dataset.range);
    }
    $('interval').onbeforetoggle = e => {
      if (e.newState !== 'open') return;
      $('fromDate').value = state.interval?.from || shiftKey(todayKey(), -6);
      $('toDate').value = state.interval?.to || todayKey();
      $('fromDate').max = $('toDate').max = todayKey();
      $('toDate').min = $('fromDate').value;
    };
    $('fromDate').oninput = () => { $('toDate').min = $('fromDate').value; };
    $('interval').onsubmit = e => {
      e.preventDefault();
      state.interval = { from: $('fromDate').value, to: $('toDate').value };
      $('interval').hidePopover();
      navigate('custom');
    };
    $('prev').onclick = () => navigate('today', shiftKey(selectedKey(), -1));
    $('next').onclick = () => navigate('today', shiftKey(selectedKey(), 1));
    $('today').onclick = () => navigate('today', todayKey());
    $('calendar').onbeforetoggle = e => {
      if (e.newState !== 'open') return;
      month = selectedKey().slice(0, 7) + '-01';
      drawMonth();
      const bounds = $('pick').getBoundingClientRect();
      Object.assign($('calendar').style, { top: bounds.bottom + 8 + 'px', left: bounds.left + 'px' });
    };
    for (const [id, delta] of [['backMonth', -1], ['nextMonth', 1]]) {
      $(id).onclick = () => {
        const d = parseKey(month);
        d.setMonth(d.getMonth() + delta);
        month = dateKey(d);
        drawMonth();
      };
    }
    $('dates').onclick = e => {
      if (e.target.dataset.key) navigate('today', e.target.dataset.key);
    };
    $('search').oninput = () => {
      state.appsExpanded = false;
      if (state.snapshot) renderApps(aggregate(state.snapshot.days));
    };
    el.ribbonHost.onclick = e => {
      const row = e.target.closest('.ribbon-row, .day-bar');
      if (row) navigate('today', row.dataset.date);
    };
    document.addEventListener('keydown', e => {
      if (!el.settings.hidden || document.querySelector(':popover-open, dialog[open]') || $('content').dataset.page === 'goals' || e.target.matches('input, select') || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.matches('.day-bar, .ribbon-row') && ['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        e.target.click();
      } else if (state.range === 'today') {
        if (e.key === 'ArrowLeft') $('prev').click();
        if (e.key === 'ArrowRight') $('next').click();
      }
    });

    el.pauseBtn.addEventListener('click', () => api.setPaused(!(state.live && state.live.paused)));

    const focusFrom = (e) => {
      const row = e.target.closest('[data-app]');
      setFocus(row ? Number(row.dataset.app) : null);
    };
    for (const host of [el.apps, el.legend]) {
      host.addEventListener('pointerover', focusFrom);
      host.addEventListener('pointerleave', () => setFocus(null));
    }

    const dialog = $('removeDialog');
    el.content.addEventListener('click', e => {
      const ignore = e.target.closest('[data-ignore]');
      if (!ignore) return;
      dialog.dataset.idx = ignore.dataset.ignore;
      dialog.returnValue = '';
      $('removeName').textContent = appName(ignore.dataset.ignore);
      dialog.showModal();
    });
    dialog.addEventListener('close', async () => {
      if (dialog.returnValue !== 'remove') return;
      try {
        if (!await api.ignoreApp(Number(dialog.dataset.idx))) throw new Error('Приложение не найдено');
        setFocus(null);
        await refresh();
      } catch (err) {
        el.error.hidden = false;
        el.error.textContent = err.message;
      }
    });
    el.apps.addEventListener('click', e => {
      if (e.target.closest('#appsMore')) {
        state.appsExpanded = !state.appsExpanded;
        renderApps(aggregate(state.snapshot.days));
      }
    });

    bindTooltips();
    bindSettings();
  }

  /* ── Старт ───────────────────────────────────────────────────── */

  const personal = personalViews({ state, api, $, esc, exactTime, fmtDuration, iconHtml, siteIconHtml, removeButton, navigate, refresh });
  renderAxis();
  buildNowCard();
  bindEvents();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  api.onTick(onTick);
  api.onMinute(() => { if (state.range !== 'today' || !state.date) refresh(); });
  refresh();
})();
