'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

// Берём обе версии из самого пакета. Каталог версии определяется по пути
// активного EXE, чтобы не привязываться к дате обновления ChatGPT.
async function packageIcons(file) {
  if (!/[\\/]WindowsApps[\\/]OpenAI\.(?:Codex|ChatGPT)_[^\\/]+[\\/]app[\\/]ChatGPT\.exe$/i.test(file)) return null;
  const assets = path.join(path.dirname(file), '..', 'assets');
  const read = async variant => {
    const png = await fs.readFile(path.join(assets, 'Square44x44Logo.targetsize-64_altform-' + variant + '.png'));
    return 'data:image/png;base64,' + png.toString('base64');
  };
  try {
    const [icon, lightIcon] = await Promise.all([read('unplated'), read('lightunplated')]);
    return { icon, lightIcon };
  } catch {
    return null;
  }
}

module.exports = { packageIcons };
