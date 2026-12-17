'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Единственный мост между интерфейсом и главным процессом.
function subscribe(channel, cb) {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('control', {
  getSnapshot: (range, date) => ipcRenderer.invoke('snapshot', range, date),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  personal: (action, input) => ipcRenderer.invoke('personal', action, input),
  exportCsv: csv => ipcRenderer.invoke('export', csv),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  setPaused: (paused) => ipcRenderer.invoke('tracking:pause', paused),
  openDataFolder: () => ipcRenderer.invoke('data:open'),
  resetData: () => ipcRenderer.invoke('data:reset'),
  ignoreApp: (idx) => ipcRenderer.invoke('apps:ignore', idx),
  unignoreApp: (name) => ipcRenderer.invoke('apps:unignore', name),
  onTick: (cb) => subscribe('tick', cb),
  onMinute: (cb) => subscribe('minute', cb)
});
