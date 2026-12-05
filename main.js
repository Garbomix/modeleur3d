const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');

// Fichier .m3d passé au lancement (double-clic dans l'Explorateur)
const projectArg = (argv) => argv.slice(1).find((a) => /\.m3d$/i.test(a) && fs.existsSync(a));

function createWindow(file) {
  const win = new BrowserWindow({
    width: 1400, height: 900, backgroundColor: '#2a2c33',
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setMenuBarVisibility(false);
  win.loadFile('index.html');
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('version', app.getVersion());
    if (typeof file === 'string') win.webContents.send('open-path', { path: file, data: fs.readFileSync(file, 'utf8') });
    if (app.isPackaged && BrowserWindow.getAllWindows().length === 1) autoUpdater.checkForUpdates().catch(() => {});
  });
}

// --- Mises à jour : on demande avant de télécharger ---
const sendAll = (info) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('update', info));
autoUpdater.autoDownload = false;
autoUpdater.on('update-available', (i) => sendAll({ state: 'available', version: i.version }));
autoUpdater.on('download-progress', (p) => sendAll({ state: 'progress', percent: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', () => sendAll({ state: 'ready' }));
autoUpdater.on('error', (e) => sendAll({ state: 'error', message: String(e.message || e) }));
ipcMain.on('update-download', () => autoUpdater.downloadUpdate());
ipcMain.on('update-install', () => autoUpdater.quitAndInstall(true, true));

// --- Fichiers ---
// Avec un chemin : on réécrit ce fichier directement. Sans chemin : on demande où enregistrer.
ipcMain.handle('save-file', async (e, { name, filters, data, path: target }) => {
  let filePath = target;
  if (!filePath) {
    const res = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: name, filters });
    if (res.canceled) return null;
    filePath = res.filePath;
  }
  fs.writeFileSync(filePath, typeof data === 'string' ? data : Buffer.from(data));
  return filePath;
});
ipcMain.handle('open-file', async (e) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    filters: [{ name: 'Projet Modeleur 3D', extensions: ['m3d'] }], properties: ['openFile'],
  });
  return canceled ? null : { path: filePaths[0], data: fs.readFileSync(filePaths[0], 'utf8') };
});
ipcMain.handle('open-stl', async (e) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    filters: [{ name: 'Fichier STL', extensions: ['stl'] }], properties: ['openFile'],
  });
  return canceled ? null : { path: filePaths[0], data: fs.readFileSync(filePaths[0]) };
});
ipcMain.on('new-window', () => createWindow());

// Un seul logiciel ouvert : un double-clic sur un autre projet l'ouvre dans une nouvelle fenêtre
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => createWindow(projectArg(argv)));
  app.whenReady().then(() => createWindow(projectArg(process.argv)));
}
app.on('window-all-closed', () => app.quit());
