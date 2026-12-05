const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  openFile: () => ipcRenderer.invoke('open-file'),
  openStl: () => ipcRenderer.invoke('open-stl'),
  newWindow: () => ipcRenderer.send('new-window'),
  onOpenPath: (cb) => ipcRenderer.on('open-path', (_e, res) => cb(res)),
  onVersion: (cb) => ipcRenderer.on('version', (_e, v) => cb(v)),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, info) => cb(info)),
  downloadUpdate: () => ipcRenderer.send('update-download'),
  installUpdate: () => ipcRenderer.send('update-install'),
});
