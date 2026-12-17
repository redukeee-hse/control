'use strict';

function personalViews({ state, api, $, esc, exactTime, fmtDuration, iconHtml, siteIconHtml, removeButton, navigate, refresh }) {
  let profile = { rules: {}, limits: {}, tasks: [], theme: 'dark', goal: 0, reminders: true };
  let page = 'overview';
  let kind = 'app';
  let editing = null;
  let catalog = [];
  let exportRows = [];
  let maxRows = 75;
  let toastId;
  let sort = 'time';
  let pastSites = [];
  const labels = Metrics.labels;
  const dateText = d => new Date(d + 'T12:00:00').toLocaleDateString('ru-RU');
  const pad = x => String(x).padStart(2, '0');
  const clock = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(pad).join(':');
  const percent = (n, d) => d ? Math.round(100 * n / d) + '%' : '—';
  const empty = text => '<div class="empty">' + text + '</div>';

  function toast(text) {
    clearTimeout(toastId);
    $('toast').hidden = false;
    $('toast').textContent = text;
    toastId = setTimeout(() => { $('toast').hidden = true; }, 3500);
  }

  function applyTheme() {
    document.documentElement.dataset.theme = profile.theme;
    $('theme').title = profile.theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему';
  }

  async function save(action, input) {
    try {
      const result = await api.personal(action, input);
      profile = result.personal;
      if (state.live) state.live.taskId = result.taskId;
      applyTheme();
      syncForms();
      render();
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }

  function show(next, limitKey) {
    page = next;
    $('content').dataset.page = page;
    for (const id of ['reports', 'tasks', 'goals']) $(id).hidden = page !== id;
    for (const btn of $('pages').children) btn.setAttribute('aria-pressed', btn.dataset.page === page);
    $('content').scrollTop = 0;
    $('tooltip').hidden = true;
    if (page === 'goals') loadCatalog(limitKey);
    render();
  }

  function summary(day) {
    return Metrics.summarize(day.seconds, day.sites, state.snapshot.apps, profile.rules);
  }

  function selected() {
    const last = state.snapshot.days.at(-1);
    const sites = last?.date === state.snapshot.today ? pastSites.concat(last.sites || []) : pastSites;
    return Metrics.summarize(state.agg.perApp, sites, state.snapshot.apps, profile.rules);
  }

  function balance(report) {
    const { groups, total } = report;
    const goal = profile.goal * 60;
    const progress = goal && state.range === 'today' && !state.date ? 'Продуктивность · цель ' + fmtDuration(goal) : 'Продуктивность';
    $('balance').innerHTML = '<div class="ring" style="--pct:' + (total ? groups.focus / total * 100 : 0) +
      '%"><b>' + percent(groups.focus, total) + '</b></div><div class="breakdown"><div class="eyebrow">' +
      progress + '</div>' + Object.entries(labels).map(([id, label]) =>
        '<div class="line ' + id + '" title="' + exactTime(groups[id]) + '"><i></i>' + label +
        '<strong>' + fmtDuration(groups[id]) + '</strong></div>').join('') + '</div>';
  }

  function categoryPicker(row) {
    return '<select aria-label="Категория ' + esc(row.name) + '" class="tag ' + row.category + '" data-rule="' + esc(row.key) + '">' +
      Object.entries({ auto: 'Авто · ' + labels[row.auto], ...labels }).map(([k, text]) =>
        '<option value="' + k + '"' + ((profile.rules[row.key] || 'auto') === k ? ' selected' : '') + '>' + text + '</option>').join('') +
      '</select>';
  }

  function renderReport(report) {
    if (document.activeElement?.matches('[data-rule]')) return;
    const filter = $('filter').value.trim().toLowerCase();
    const category = $('category').value;
    const daily = kind === 'day';
    const sessions = kind === 'session';
    $('filter').hidden = $('category').hidden = daily;
    for (const btn of $('kinds').children) btn.setAttribute('aria-pressed', btn.dataset.kind === kind);
    let titles, csv, note, html;
    const match = r => (!category || category === r.category) && r.name.toLowerCase().includes(filter);
    let sum = 0;
    if (daily) {
      titles = ['Дата', 'Активное время', ...Object.values(labels), 'Доля продуктивного'];
      const days = [...state.snapshot.days].reverse().filter(day => day.total);
      csv = days.map(day => {
        const { groups, total } = summary(day);
        sum += total;
        return [day.date, clock(total), ...Object.values(groups).map(clock), percent(groups.focus, total)];
      });
      html = csv.slice(0, maxRows).map(([date, ...values]) =>
        '<tr><td><button class="text-btn" data-open="' + date + '">' + dateText(date) +
        ' ↗</button></td>' + values.map(val => '<td>' + val + '</td>').join('') + '</tr>');
      note = 'Нажмите на дату, чтобы открыть обзор этого дня.';
    } else if (sessions) {
      titles = ['Сайт', 'Дата', 'Начало', 'Конец', 'Длительность', 'Категория'];
      csv = [];
      for (const day of [...state.snapshot.days].reverse()) {
        for (const [, host, start, sec] of [...(day.sessions || [])].reverse()) {
          const row = report.rows.get('site:' + host);
          if (!row || !match(row)) continue;
          sum += sec;
          csv.push([host, day.date, clock(start), clock(start + sec), clock(sec), labels[row.category]]);
        }
      }
      html = csv.slice(0, maxRows).map(([name, date, ...cells]) =>
        '<tr><td><div class="resource">' + siteIconHtml(name) + '<span>' + esc(name) + '</span></div></td><td>' +
        dateText(date) + '</td>' + cells.map(val => '<td>' + val + '</td>').join('') + '</tr>');
      note = 'Сеансы Comet с момента обновления. В прежних записях доступны только суммы по сайтам.';
    } else {
      titles = [kind === 'site' ? 'Сайт' : 'Приложение', 'Время', 'Доля', 'Категория', 'Лимит'];
      const rows = [...report.rows.values()].filter(r => r.key.startsWith(kind + ':') && match(r))
        .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ru') : b.sec - a.sec);
      let base = report.total;
      if (kind === 'site') base = [...report.rows.values()].reduce((s,r) => s + (state.snapshot.apps[r.idx]?.comet ? r.sec : 0), 0);
      csv = rows.map(r => {
        sum += r.sec;
        return [r.name, clock(r.sec), percent(r.sec, base), labels[r.category], profile.limits[r.key]?.minutes || ''];
      });
      html = rows.slice(0, maxRows).map(r => {
        const limit = profile.limits[r.key]?.minutes;
        return '<tr><td><div class="resource">' + (kind === 'app' ? iconHtml(r.idx, 23) : siteIconHtml(r.name)) +
          '<span title="' + esc(r.name) + '">' + esc(r.name) + '</span></div></td><td>' + exactTime(r.sec) +
          '</td><td>' + percent(r.sec, base) + '</td><td>' + categoryPicker(r) +
          '</td><td><div class="report-actions"><button class="text-btn" data-budget="' + esc(r.key) + '">' +
          (limit ? limit + ' мин' : '+ Лимит') + '</button>' + (kind === 'app' ? removeButton(r.idx) : '') + '</div></td></tr>';
      });
      note = kind === 'site' ? 'Доля от времени Comet. Категория сайта имеет приоритет над категорией браузера.' :
        'Доля от активного времени. Категории применяются ко всей истории. Для Comet учитывается только остаток без сайта.';
    }
    $('reportInfo').textContent = note;
    exportRows = [titles, ...csv];
    $('export').disabled = !csv.length;
    $('reportTable').tHead.innerHTML = '<tr>' + titles.map((t, i) =>
      '<th>' + (!daily && !sessions && i < 2 ? '<button data-sort="' + (i ? 'time' : 'name') + '">' + t +
        (sort === (i ? 'time' : 'name') ? (i ? ' ↓' : ' ↑') : '') + '</button>' : t) + '</th>').join('') + '</tr>';
    $('reportTable').tBodies[0].innerHTML = html.join('');
    $('reportFoot').innerHTML = csv.length ? '<span>Записей ' + csv.length + ' · Всего ' + exactTime(sum) +
      '</span>' + (csv.length > maxRows ? '<button class="btn" id="moreRows">Показать ещё</button>' : '') :
      empty(filter || category ? 'По этим условиям ничего не найдено' : 'За выбранный период записей нет');
  }

  function taskTime(rows, id) {
    return (rows || []).reduce((n, [, key, sec]) => n + (key === id ? sec : 0), 0);
  }

  function renderTasks() {
    const live = state.live;
    const current = profile.tasks.find(t => t.id === live?.taskId);
    $('timerNote').textContent = current ? (live.status === 'active' ? 'Идёт учёт' : live.paused ? 'Учёт на паузе' :
      live.skipped?.reason === 'self' ? 'Перейдите в рабочее приложение, чтобы продолжить отсчёт' : 'Автопауза') : 'Учитывается только активное время';
    $('running').innerHTML = current ? '<strong>' + esc(current.name) + '</strong><span>Сегодня · ' +
      clock(taskTime(live.tasks, current.id)) + '</span><button class="btn" data-start="">Стоп</button>' : '';
    const projects = new Map();
    const totals = new Map();
    for (const d of state.snapshot.days) for (const [, id, sec] of d.tasks || []) totals.set(id, (totals.get(id) || 0) + sec);
    for (const task of profile.tasks) {
      const project = task.project || 'Без проекта';
      if (!projects.has(project)) projects.set(project, []);
      projects.get(project).push(task);
    }
    $('projects').innerHTML = [...projects].map(([name, list]) => {
      const total = list.reduce((n,t) => n + (totals.get(t.id) || 0), 0);
      const visible = list.filter(t => !t.done || $('showDone').checked);
      if (!visible.length && !total) return '';
      return '<div class="project-head"><b>' + esc(name) + '</b><span>За период · ' + exactTime(total) + '</span></div>' +
        visible.map(t => '<div class="task-row"><input type="checkbox" aria-label="Завершить ' + esc(t.name) +
          '" data-done="' + t.id + '"' + (t.done ? ' checked' : '') + '><button class="edit" title="Изменить задачу" data-edit="' +
          t.id + '">' + esc(t.name) + ' ✎</button><span>' + exactTime(totals.get(t.id) || 0) +
          '</span>' + (t.done ? '<small>Готово</small>' : '<button class="btn" data-start="' + (current === t ? '' : t.id) +
          '">' + (current === t ? 'Стоп' : '▷ Старт') + '</button>') + '</div>').join('');
    }).join('') || empty('Добавьте задачу и нажмите «Старт». Задачи с одинаковым названием проекта появятся вместе.');
  }

  function syncForms() {
    $('goalMinutes').value = profile.goal || '';
    $('clearGoal').hidden = !profile.goal;
    $('reminders').checked = profile.reminders;
    $('projectList').innerHTML = [...new Set(profile.tasks.map(t => t.project).filter(Boolean))]
      .map(name => '<option value="' + esc(name) + '"></option>').join('');
  }

  async function loadCatalog(key) {
    try {
      const all = await api.getSnapshot('all');
      const names = new Map(Object.entries(all.apps).map(([id, meta]) => ['app:' + id, meta.name]));
      for (const day of all.days) for (const [, host] of day.sites || []) names.set('site:' + host, host);
      catalog = [...names].sort((a,b) => a[1].localeCompare(b[1], 'ru'));
      const prev = key || $('limitKey').value;
      $('limitKey').innerHTML = '<option value="">Приложение или сайт…</option>' + catalog.map(([id,name]) =>
        '<option value="' + esc(id) + '">' + esc(name) + (id.startsWith('site:') ? ' · сайт' : '') + '</option>').join('');
      if (names.has(prev)) $('limitKey').value = prev;
    } catch (e) { toast(e.message); }
  }

  function renderGoals() {
    const live = state.live;
    if (!live) return;
    const today = Metrics.summarize(live.seconds, live.sites, state.snapshot.names || state.snapshot.apps, profile.rules);
    const goal = profile.goal * 60;
    const time = today.groups.focus;
    $('goalTime').textContent = exactTime(time) + (goal ? ' из ' + fmtDuration(goal) + ' · ' + percent(time, goal) : ' · Цель не задана');
    $('goalBar').hidden = !goal;
    $('goalBar').max = goal || 1;
    $('goalBar').value = time;
    $('limits').innerHTML = Object.entries(profile.limits).map(([id, { name, minutes }]) => {
      const sec = today.rows.get(id)?.sec || 0;
      const left = minutes * 60 - sec;
      return '<div class="limit-row ' + (left <= 0 ? 'distract' : '') + '"><strong>' + esc(name) +
        '</strong><span>' + exactTime(sec) + ' из ' + fmtDuration(minutes * 60) + '</span><span>' +
        (left > 0 ? 'Осталось ' + exactTime(left) : 'Лимит исчерпан') +
        '</span><button class="text-btn" data-limit="' + esc(id) + '">Изменить</button><button class="text-btn" data-remove="' +
        esc(id) + '">Убрать</button><progress max="' + minutes * 60 + '" value="' + sec + '"></progress></div>';
    }).join('') || empty('Лимитов пока нет. Выберите приложение или сайт из истории.');
  }

  function render() {
    if (!state.agg || document.hidden) return;
    $('taskDot').hidden = !state.live?.taskId;
    if (page === 'overview') balance(selected());
    if (page === 'reports') renderReport(selected());
    if (page === 'tasks') renderTasks();
    if (page === 'goals') renderGoals();
  }

  function resetForm() {
    editing = null;
    $('taskForm').reset();
    $('cancelTask').hidden = true;
    $('saveTask').textContent = 'Добавить задачу';
  }

  function chooseLimit(key) {
    if (page !== 'goals') show('goals', key);
    $('limitKey').value = key;
    $('limitMinutes').value = profile.limits[key]?.minutes || 60;
    $('limitMinutes').focus();
    $('limitMinutes').select();
  }

  function report(type, filter = '') {
    kind = type;
    maxRows = 75;
    $('filter').value = filter;
    $('category').value = '';
    show('reports');
  }

  $('pages').onclick = e => {
    const btn = e.target.closest('[data-page]');
    if (btn) show(btn.dataset.page);
  };
  $('theme').onclick = () => save('theme', { value: profile.theme === 'light' ? 'dark' : 'light' });
  $('balance').onclick = () => report('app');
  $('kinds').onclick = e => { if (e.target.dataset.kind) report(e.target.dataset.kind); };
  $('filter').oninput = $('category').onchange = () => { maxRows = 75; render(); };
  $('reports').onchange = async e => {
    const key = e.target.dataset.rule;
    if (!key) return;
    e.target.blur();
    if (await save('category', { key, value: e.target.value })) toast('Категория обновлена для всей истории');
  };
  $('reports').onclick = e => {
    const { open, budget, sort: field } = e.target.dataset;
    if (open) { show('overview'); navigate('today', open); }
    if (budget) chooseLimit(budget);
    if (field) { sort = field; render(); }
    if (e.target.id === 'moreRows') { maxRows += 75; render(); }
  };
  $('export').onclick = async () => {
    try {
      if (await api.exportCsv(Metrics.csv(exportRows))) toast('Отчёт сохранён');
    } catch (e) { toast(e.message); }
  };
  $('taskForm').onsubmit = async e => {
    e.preventDefault();
    if (await save('task', { name: $('taskName').value, project: $('project').value, id: editing })) resetForm();
  };
  $('cancelTask').onclick = resetForm;
  $('showDone').onchange = render;
  $('tasks').onclick = e => {
    const { edit, start, done } = e.target.dataset;
    if (start !== undefined) save('timer', { id: start });
    if (done) save('complete', { id: done, value: e.target.checked });
    if (edit) {
      editing = edit;
      const task = profile.tasks.find(t => t.id === edit);
      $('taskName').value = task.name;
      $('project').value = task.project;
      $('saveTask').textContent = 'Сохранить';
      $('cancelTask').hidden = false;
      $('taskName').focus();
    }
  };
  $('goalForm').onsubmit = async e => {
    e.preventDefault();
    if (await save('goal', { value: Number($('goalMinutes').value) })) toast('Дневная цель сохранена');
  };
  $('clearGoal').onclick = () => save('goal', { value: 0 });
  $('reminders').onchange = e => save('reminders', { value: e.target.checked });
  $('limitKey').onchange = e => { $('limitMinutes').value = profile.limits[e.target.value]?.minutes || 60; };
  $('limitForm').onsubmit = async e => {
    e.preventDefault();
    const key = $('limitKey').value;
    const name = catalog.find(([id]) => id === key)?.[1];
    if (name && await save('limit', { key, name, value: Number($('limitMinutes').value) })) toast('Лимит сохранён');
  };
  $('limits').onclick = e => {
    const { remove, limit } = e.target.dataset;
    if (limit) chooseLimit(limit);
    if (remove) save('limit', { key: remove, value: 0 });
  };

  return {
    render, report,
    snapshot(snap) {
      pastSites = snap.days.filter(day => day.date !== snap.today).flatMap(day => day.sites || []);
      if (snap.personal && JSON.stringify(snap.personal) !== JSON.stringify(profile)) {
        profile = snap.personal;
        syncForms();
        applyTheme();
      }
      render();
    }
  };
}
