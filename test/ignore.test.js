'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { systemAppName, ignoredLabel, pruneDay } = require('../src/ignore');

const EXPLORER = 'C:\\Windows\\explorer.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

test('оболочка Windows, служебные оверлеи и VPN-клиенты — системные', () => {
  assert.equal(systemAppName(EXPLORER), 'Проводник');
  assert.equal(systemAppName('C:\\Windows\\SystemApps\\Microsoft.Windows.StartMenuExperienceHost_cw5n1h2txyewy\\StartMenuExperienceHost.exe'), 'Меню «Пуск»');
  assert.equal(systemAppName('C:\\Windows\\SystemApps\\MicrosoftWindows.Client.CBS_cw5n1h2txyewy\\ScreenClippingHost.exe'), 'Ножницы');
  assert.equal(systemAppName('C:\\Program Files\\OpenVPN\\bin\\OPENVPN-GUI.EXE'), 'OpenVPN');
  assert.equal(systemAppName('C:\\Program Files\\NordVPN\\NordVPN.exe'), 'NordVPN');
  assert.equal(systemAppName(CHROME), null);
});

test('собственные установщик и портативный лаунчер узнаются по образцу с любой версией', () => {
  assert.equal(systemAppName('C:\\Projects\\control\\dist\\Control-Setup-0.1.0.exe'), 'Установщик Control');
  assert.equal(systemAppName('C:\\Projects\\control\\dist\\Control-0.2.0-Portable.exe'), 'Установщик Control');
  assert.equal(systemAppName('C:\\Projects\\control\\dist\\Control.exe'), null);
});

test('системные диалоги Windows тоже не учитываются', () => {
  assert.equal(systemAppName('C:\\Windows\\System32\\OpenWith.exe'), 'Диалог «Открыть с помощью»');
  assert.equal(systemAppName('C:\\Windows\\SystemApps\\Microsoft.Windows.FilePicker_cw5n1h2txyewy\\PickerHost.exe'), 'Диалог выбора файла');
  assert.equal(systemAppName('C:\\Windows\\System32\\WerFault.exe'), 'Отчёт об ошибке Windows');
});

test('другая копия Control не считается, когда передан путь к запущенной', () => {
  const own = 'C:\\Users\\Example\\AppData\\Local\\Programs\\control-tracker\\Control.exe';
  assert.equal(ignoredLabel('C:\\Projects\\control\\dist\\win-unpacked\\Control.exe', [], own), 'Control');
  assert.equal(ignoredLabel('C:\\Projects\\control\\dist\\win-unpacked\\Control.exe', []), null, 'без пути к своей копии правило не действует');
  assert.equal(ignoredLabel(CHROME, [], own), null);
});

test('пользовательский список дополняет системный', () => {
  const user = [{ name: 'myvpn.exe', label: 'Мой VPN' }];
  assert.equal(ignoredLabel('D:\\Tools\\MyVPN.exe', user), 'Мой VPN');
  assert.equal(ignoredLabel(EXPLORER, []), 'Проводник');
  assert.equal(ignoredLabel(CHROME, user), null);
});

test('из дня убираются секунды и отрезки исключённых программ, итог пересчитывается', () => {
  const day = {
    date: '2026-12-16',
    total: 1000,
    switches: 9,
    seconds: new Map([[0, 300], [1, 600], [2, 100]]),
    runs: [[600, 5, 1], [605, 2, 0], [607, 1, 1], [608, 4, 2]]
  };
  const pruned = pruneDay(day, (idx) => idx === 1);

  assert.equal(pruned.total, 400);
  assert.deepEqual(pruned.seconds, [[0, 300], [2, 100]]);
  assert.deepEqual(pruned.runs, [[605, 2, 0], [608, 4, 2]]);
  assert.equal(pruned.switches, 9);
  assert.equal(day.total, 1000, 'исходный день не меняется');
});

test('день, где были только исключённые программы, остаётся пустым', () => {
  const day = { date: '2026-12-16', total: 60, switches: 0, seconds: new Map([[1, 60]]), runs: [[600, 1, 1]] };
  const pruned = pruneDay(day, () => true);
  assert.equal(pruned.total, 0);
  assert.deepEqual(pruned.runs, []);
});
