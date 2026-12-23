const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ui', {
  cmd: (name, ...args) => ipcRenderer.send('cmd', name, ...args),
  ask: (name, ...args) => ipcRenderer.invoke('ask', name, ...args),
  on: (name, fn) => ipcRenderer.on(name, (_e, ...args) => fn(...args)),
});
