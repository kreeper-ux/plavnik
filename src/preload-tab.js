// На обычных сайтах ничего не добавляем: мост есть только у страниц самого браузера.
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'plavnik:') {
  contextBridge.exposeInMainWorld('plavnik', {
    call: (name, ...args) => ipcRenderer.invoke('page', name, ...args),
    on: (name, fn) => ipcRenderer.on(name, (_e, ...args) => fn(...args)),
  });
}
