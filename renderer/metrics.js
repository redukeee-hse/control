'use strict';

// Одна формула для экрана, экспорта и фоновых уведомлений.
const Metrics = (() => {
  const labels = { focus: 'Продуктивно', neutral: 'Нейтрально', distract: 'Отвлекает' };

  function suggest(key, name) {
    if (key.startsWith('site:')) {
      if (/(^|\.)(stepik\.org|github\.com|gitlab\.com|stackoverflow\.com|coursera\.org|docs\.google\.com|notion\.so|figma\.com|developer\.mozilla\.org|learn\.microsoft\.com|leetcode\.com)$/.test(name)) return 'focus';
      if (/(^|\.)(vk\.ru|vk\.com|tiktok\.com|instagram\.com|twitch\.tv|reddit\.com|facebook\.com)$/.test(name)) return 'distract';
    } else {
      if (/^(Visual Studio( Code)?|Cursor|Codex|ZCode|PyCharm|IntelliJ IDEA|WebStorm|Rider|Word|Excel|PowerPoint|Figma|Photoshop|Notion|Obsidian|OneNote|Blender|AutoCAD|Android Studio|Sublime Text)$/i.test(name)) return 'focus';
      if (/^(Steam|Epic Games Launcher|Battle\.net|Dota 2|Minecraft|Roblox)$/i.test(name)) return 'distract';
    }
    return 'neutral';
  }

  function summarize(seconds, sites, apps, rules = {}) {
    const rows = new Map();
    const groups = { focus: 0, neutral: 0, distract: 0 };
    let total = 0;
    function put(key, name, sec, idx) {
      const auto = suggest(key, name);
      const category = Object.hasOwn(labels, rules[key]) ? rules[key] : auto;
      const row = { key, name, sec, idx, category, auto, credited: sec };
      rows.set(key, row);
      return row;
    }
    for (const [idx, sec] of seconds) {
      total += sec;
      put('app:' + idx, apps[idx]?.name || 'Неизвестно', sec, idx);
    }
    // Из категории браузера вычитаем уже распределённые по сайтам секунды.
    for (const [idx, host, sec] of sites || []) {
      const app = rows.get('app:' + idx);
      if (!app || !app.credited) continue;
      const amount = Math.min(sec, app.credited);
      app.credited -= amount;
      const key = 'site:' + host;
      const row = rows.get(key) || put(key, host, 0, null);
      row.sec += amount;
      row.credited += amount;
    }
    for (const row of rows.values()) groups[row.category] += row.credited;
    return { rows, groups, total };
  }

  function csv(lines) {
    const cell = value => {
      let text = String(value);
      if (/^\s*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    return '\uFEFF' + lines.map(line => line.map(cell).join(';')).join('\r\n');
  }
  return { labels, suggest, summarize, csv };
})();
if (typeof module !== 'undefined') module.exports = Metrics;
