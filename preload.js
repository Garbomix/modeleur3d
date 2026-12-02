const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  openFile: () => ipcRenderer.invoke('open-file'),
  newWindow: () => ipcRenderer.send('new-window'),
  onVersion: (cb) => ipcRenderer.on('version', (_e, v) => cb(v)),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, info) => cb(info)),
  downloadUpdate: () => ipcRenderer.send('update-download'),
  installUpdate: () => ipcRenderer.send('update-install'),
});
