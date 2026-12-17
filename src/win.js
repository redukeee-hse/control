'use strict';

// Тонкая обёртка над WinAPI для ответа на вопрос «что сейчас на экране».
// Работает только на Windows: остальным платформам отдаёт бездействие.

const koffi = require('koffi');

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const GW_CHILD = 5;
const MAX_PATH_CHARS = 1024;

let api = null;

function bind() {
  if (process.platform !== 'win32') return null;

  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');

  const HANDLE = koffi.pointer('HANDLE', koffi.opaque());
  const HWND = koffi.alias('HWND', HANDLE);
  const LASTINPUTINFO = koffi.struct('LASTINPUTINFO', { cbSize: 'uint', dwTime: 'uint32' });

  return {
    lastInputInfoSize: koffi.sizeof(LASTINPUTINFO),
    GetForegroundWindow: user32.func('HWND __stdcall GetForegroundWindow()'),
    GetWindow: user32.func('HWND __stdcall GetWindow(HWND hWnd, uint32 uCmd)'),
    GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(HWND hWnd, _Out_ uint32 *lpdwProcessId)'),
    GetWindowTextW: user32.func('int32 __stdcall GetWindowTextW(HWND hWnd, _Out_ char16_t *lpString, int32 nMaxCount)'),
    GetLastInputInfo: user32.func('bool __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *plii)'),
    GetTickCount: kernel32.func('uint32 __stdcall GetTickCount()'),
    OpenProcess: kernel32.func('HANDLE __stdcall OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)'),
    QueryFullProcessImageNameW: kernel32.func('bool __stdcall QueryFullProcessImageNameW(HANDLE hProcess, uint32 dwFlags, _Out_ char16_t *lpExeName, _Inout_ uint32 *lpdwSize)'),
    CloseHandle: kernel32.func('bool __stdcall CloseHandle(HWND hObject)')
  };
}

function getApi() {
  if (api === null) {
    try {
      api = bind();
    } catch (err) {
      console.error('[win] WinAPI недоступен:', err.message);
      api = false;
    }
  }
  return api || null;
}

function pidOfHwnd(lib, hwnd) {
  const out = [0];
  if (!lib.GetWindowThreadProcessId(hwnd, out)) return 0;
  return out[0];
}

function titleOfHwnd(lib, hwnd) {
  const buf = Buffer.allocUnsafe(512 * 2);
  const len = lib.GetWindowTextW(hwnd, buf, 512);
  if (len <= 0) return '';
  return koffi.decode(buf, 'char16_t', len);
}

function isFrameHost(exePath) {
  return /\\applicationframehost\.exe$/i.test(exePath || '');
}

// Путь к исполняемому файлу процесса по PID.
function processPath(pid) {
  const lib = getApi();
  if (!lib || !pid) return null;

  const handle = lib.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;

  try {
    const size = [MAX_PATH_CHARS];
    const buf = Buffer.allocUnsafe(MAX_PATH_CHARS * 2);
    if (!lib.QueryFullProcessImageNameW(handle, 0, buf, size)) return null;
    return koffi.decode(buf, 'char16_t', size[0]);
  } finally {
    lib.CloseHandle(handle);
  }
}

// Активное окно: { pid, exePath, title } или null, если окно не определить.
// Окна приложений из Microsoft Store принадлежат ApplicationFrameHost,
// поэтому заглядываем в дочернее окно ради настоящего процесса.
function foreground() {
  const lib = getApi();
  if (!lib) return null;

  const hwnd = lib.GetForegroundWindow();
  if (!hwnd) return null;

  const pid = pidOfHwnd(lib, hwnd);
  if (!pid) return null;

  let exePath = processPath(pid);
  const title = titleOfHwnd(lib, hwnd);

  if (isFrameHost(exePath)) {
    const child = lib.GetWindow(hwnd, GW_CHILD);
    const childPid = child ? pidOfHwnd(lib, child) : 0;
    const childPath = childPid ? processPath(childPid) : null;
    if (childPath && !isFrameHost(childPath)) exePath = childPath;
  }

  if (!exePath) return null;
  return { pid, exePath, title };
}

// Сколько миллисекунд назад было последнее действие мышью или клавиатурой.
function idleMs() {
  const lib = getApi();
  if (!lib) return 0;

  const info = { cbSize: lib.lastInputInfoSize };
  if (!lib.GetLastInputInfo(info)) return 0;
  return (lib.GetTickCount() - info.dwTime) >>> 0;
}

module.exports = { foreground, idleMs, processPath };
