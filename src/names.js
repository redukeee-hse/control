'use strict';

const path = require('path');

// Человекочитаемые имена известных программ; для остальных берём имя файла.
const KNOWN = new Map(Object.entries({
  'chrome.exe': 'Google Chrome',
  'msedge.exe': 'Microsoft Edge',
  'firefox.exe': 'Firefox',
  'brave.exe': 'Brave',
  'opera.exe': 'Opera',
  'vivaldi.exe': 'Vivaldi',
  'explorer.exe': 'Проводник',

  'code.exe': 'Visual Studio Code',
  'cursor.exe': 'Cursor',
  'windsurf.exe': 'Windsurf',
  'zcode.exe': 'ZCode',
  'trae.exe': 'Trae',
  'idea64.exe': 'IntelliJ IDEA',
  'pycharm64.exe': 'PyCharm',
  'webstorm64.exe': 'WebStorm',
  'rider64.exe': 'Rider',
  'clion64.exe': 'CLion',
  'goland64.exe': 'GoLand',
  'devenv.exe': 'Visual Studio',
  'sublime_text.exe': 'Sublime Text',
  'notepad++.exe': 'Notepad++',
  'notepad.exe': 'Блокнот',
  'windowsterminal.exe': 'Терминал',
  'cmd.exe': 'Командная строка',
  'powershell.exe': 'Windows PowerShell',
  'pwsh.exe': 'PowerShell',

  'slack.exe': 'Slack',
  'discord.exe': 'Discord',
  'telegram.exe': 'Telegram',
  'teams.exe': 'Microsoft Teams',
  'ms-teams.exe': 'Microsoft Teams',
  'whatsapp.exe': 'WhatsApp',
  'zoom.exe': 'Zoom',

  'spotify.exe': 'Spotify',
  'vlc.exe': 'VLC',
  'mpc-hc64.exe': 'Media Player Classic',
  'foobar2000.exe': 'Foobar2000',

  'winword.exe': 'Word',
  'excel.exe': 'Excel',
  'powerpnt.exe': 'PowerPoint',
  'outlook.exe': 'Outlook',
  'olk.exe': 'Outlook',
  'onenote.exe': 'OneNote',
  'msaccess.exe': 'Access',

  'acrobat.exe': 'Adobe Acrobat',
  'acrord32.exe': 'Adobe Acrobat Reader',
  'foxitpdfreader.exe': 'Foxit Reader',
  'photoshop.exe': 'Photoshop',
  'illustrator.exe': 'Illustrator',
  'figma.exe': 'Figma',
  'blender.exe': 'Blender',
  'afterfx.exe': 'After Effects',

  'steam.exe': 'Steam',
  'epicgameslauncher.exe': 'Epic Games',
  'battle.net.exe': 'Battle.net',
  'riotclientservices.exe': 'Riot Client',

  'taskmgr.exe': 'Диспетчер задач',
  'snippingtool.exe': 'Ножницы',
  'screenclippinghost.exe': 'Ножницы',
  'calculator.exe': 'Калькулятор',
  'calculatorapp.exe': 'Калькулятор',
  'mspaint.exe': 'Paint',
  'wordpad.exe': 'WordPad',
  'write.exe': 'WordPad',

  'obs64.exe': 'OBS Studio',
  'qbittorrent.exe': 'qBittorrent',
  'keepass.exe': 'KeePass',
  '1password.exe': '1Password'
}));

function appName(exePath) {
  const file = path.basename(exePath);
  const known = KNOWN.get(file.toLowerCase());
  if (known) return known;

  const base = file.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
  return base.length ? base[0].toUpperCase() + base.slice(1) : file;
}

module.exports = { appName };
