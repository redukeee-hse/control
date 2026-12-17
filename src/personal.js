'use strict';

const { randomUUID } = require('crypto');
const { labels } = require('../renderer/metrics');
const { validHost } = require('./comet');

function profile(data = {}) {
  return { theme: 'dark', rules: {}, limits: {}, tasks: [], goal: 0, reminders: true, sent: {}, ...data };
}

function change(data, action, input = {}) {
  const { key, value, id } = input;
  const task = data.tasks.find(t => t.id === id);
  const title = text => typeof text === 'string' ? text.trim().slice(0, 100) : '';
  const minutes = Number.isInteger(value) && value >= 0 && value <= 1440;
  if (action === 'category' || action === 'limit') {
    if (typeof key !== 'string' || !(/^app:\d+$/.test(key) ||
        (key.startsWith('site:') && validHost(key.slice(5))))) throw new Error('Выберите приложение или сайт');
  }
  switch (action) {
    case 'theme':
      data.theme = value === 'light' ? 'light' : 'dark';
      break;
    case 'category':
      if (value === 'auto') delete data.rules[key];
      else if (Object.hasOwn(labels, value)) data.rules[key] = value;
      else throw new Error('Неизвестная категория');
      break;
    case 'goal':
    case 'limit':
      if (!minutes) throw new Error('Укажите время в пределах суток');
      if (action === 'goal') data.goal = value;
      else if (!value) delete data.limits[key];
      else data.limits[key] = { minutes: value, name: title(input.name) };
      break;
    case 'reminders':
      data.reminders = Boolean(value);
      break;
    case 'task': {
      const name = title(input.name);
      const project = title(input.project);
      if (!name) throw new Error('Введите название задачи');
      if (task) Object.assign(task, { name, project });
      else data.tasks.push({ name, project, id: randomUUID(), done: false });
      break;
    }
    case 'complete':
      if (!task) throw new Error('Задача не найдена');
      task.done = Boolean(value);
      break;
    default:
      throw new Error('Неизвестное действие');
  }
}

function alerts(data, summary, date) {
  if (!data.reminders) return [];
  const messages = [];
  if (data.sent.date !== date) data.sent = { date };
  function once(key, text) {
    if (data.sent[key]) return;
    data.sent[key] = true;
    messages.push(text);
  }
  if (data.goal && summary.groups.focus >= data.goal * 60) {
    once('goal:' + data.goal, 'Дневная цель достигнута · ' + data.goal + ' мин продуктивного времени');
  }
  for (const [key, limit] of Object.entries(data.limits)) {
    const row = summary.rows.get(key);
    if (!row) continue;
    if (row.sec >= limit.minutes * 60) once(key + ':' + limit.minutes, row.name + ' · исчерпан лимит ' + limit.minutes + ' мин');
    else if (limit.minutes > 5 && row.sec >= (limit.minutes - 5) * 60) {
      once('early:' + key + ':' + limit.minutes, row.name + ' · до лимита осталось не больше 5 минут');
    }
  }
  return messages;
}

module.exports = { profile, change, alerts };
