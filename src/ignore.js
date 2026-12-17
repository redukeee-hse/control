'use strict';

const path = require('path');

// Системные окна, которые Control не учитывает: оболочка Windows, служебные оверлеи и VPN-клиенты.
// Ключ — имя процесса в нижнем регистре, значение — название для интерфейса.
const SYSTEM_APPS = new Map(Object.entries({
  'explorer.exe': 'Проводник',
  'startmenuexperiencehost.exe': 'Меню «Пуск»',
  'shellexperiencehost.exe': 'Оболочка Windows',
  'searchhost.exe': 'Поиск Windows',
  'searchapp.exe': 'Поиск Windows',
  'textinputhost.exe': 'Панель ввода',
  'screenclippinghost.exe': 'Ножницы',
  'openwith.exe': 'Диалог «Открыть с помощью»',
  'pickerhost.exe': 'Диалог выбора файла',
  'werfault.exe': 'Отчёт об ошибке Windows',
  'applicationframehost.exe': 'Оболочка Windows',
  'lockapp.exe': 'Экран блокировки',
  'logonui.exe': 'Экран входа',
  'dwm.exe': 'Диспетчер окон',

  'openvpn.exe': 'OpenVPN',
  'openvpn-gui.exe': 'OpenVPN',
  'openvpnconnect.exe': 'OpenVPN Connect',
  'wireguard.exe': 'WireGuard',
  'tailscale.exe': 'Tailscale',
  'cloudflare warp.exe': 'Cloudflare WARP',
  'nordvpn.exe': 'NordVPN',
  'protonvpn.exe': 'Proton VPN',
  'surfshark.exe': 'Surfshark',
  'windscribe.exe': 'Windscribe',
  'expressvpn.exe': 'ExpressVPN',
  'mullvad vpn.exe': 'Mullvad VPN',
  'mozilla vpn.exe': 'Mozilla VPN',
  'tunnelbear.exe': 'TunnelBear',
  'viscosity.exe': 'Viscosity',
  'hiddify.exe': 'Hiddify',
  'v2rayn.exe': 'v2rayN',
  'nekoray.exe': 'NekoRay',
  'nekobox.exe': 'NekoBox',
  'amneziavpn.exe': 'AmneziaVPN'
}));

// В имени собственных установщика и портативного лаунчера есть версия, поэтому узнаём их по образцу
const OWN_LAUNCHERS = [/^control-setup-.*\.exe$/, /^control-.*-portable\.exe$/];

function processName(exePath) {
  return path.basename(exePath).toLowerCase();
}

// Название системной программы по пути к её исполняемому файлу или null, если она не системная
function systemAppName(exePath) {
  const name = processName(exePath);
  if (SYSTEM_APPS.has(name)) return SYSTEM_APPS.get(name);
  if (OWN_LAUNCHERS.some((pattern) => pattern.test(name))) return 'Установщик Control';
  return null;
}

// Название, под которым программа исключена из учёта, или null, если она учитывается.
// Пользовательский список приходит из настроек в виде [{ name, label }].
// ownExe — путь к самому Control: другая его копия (второй профиль) тоже не считается.
function ignoredLabel(exePath, userIgnored = [], ownExe = '') {
  const name = processName(exePath);
  if (ownExe && name === processName(ownExe)) return 'Control';
  const user = userIgnored.find((app) => app && app.name === name);
  return systemAppName(exePath) || (user ? user.label : null) || null;
}

// Убирает из дня исключённые приложения: секунды, отрезки ленты и итог пересчитываются.
function pruneDay(day, isIgnored) {
  const seconds = [];
  let total = 0;
  for (const [idx, sec] of day.seconds) {
    if (isIgnored(idx)) continue;
    seconds.push([idx, sec]);
    total += sec;
  }
  const runs = day.runs.filter((run) => !isIgnored(run[2])).map((run) => [...run]);
  const sites = (day.sites || []).filter(([idx]) => !isIgnored(idx)).map(row => [...row]);
  const visible = new Set(seconds.map(([idx]) => idx));
  const copy = rows => (rows || []).filter(([idx]) => visible.has(idx)).map(row => [...row]);
  return { date: day.date, total, switches: day.switches, seconds, runs, sites,
    sessions: copy(day.sessions), tasks: copy(day.tasks) };
}

module.exports = { SYSTEM_APPS, processName, systemAppName, ignoredLabel, pruneDay };
