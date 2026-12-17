'use strict';

const { dateKey } = require('./tracker');
const { pruneDay } = require('./ignore');

function validDate(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key)
    && dateKey(new Date(key + 'T12:00:00')) === key;
}

function period(store, current, range, requested, today, isIgnored) {
  const date = range === 'today' && validDate(requested) && requested <= today ? requested : today;
  const recorded = store.listDays().filter(key => key <= today && validDate(key));
  if (current?.total && current.date === today && !recorded.includes(today)) recorded.push(today);

  const first = new Date(today + 'T12:00:00');
  first.setDate(first.getDate() - (range === 'month' ? 29 : 6));
  let from = date;
  let to = date;
  if (range === 'custom') {
    if (!validDate(requested?.from) || !validDate(requested?.to) ||
        requested.from > requested.to || requested.to > today) throw new Error('Проверьте даты периода');
    ({ from, to } = requested);
  } else if (range === 'all') from = recorded[0] || today;
  else if (range !== 'today') from = dateKey(first);
  const keys = range === 'today' ? [date] : recorded.filter(key => key >= from && key <= to);
  const days = [];
  for (const key of keys) {
    const day = current?.date === key ? current : store.loadDay(key);
    if (!day) continue;
    const visible = pruneDay(day, isIgnored);
    if (visible.total || visible.runs.length) days.push(visible);
  }
  return { range, today, date, from, to, recorded, days };
}

module.exports = { period };
