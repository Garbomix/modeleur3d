const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, backgroundColor: '#1e1f24',
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setMenuBarVisibility(false);
  win.loadFile('index.html');
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('version', app.getVersion());
    if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {});
  });
}

// --- Mises à jour : on demande avant de télécharger ---
autoUpdater.autoDownload = false;
autoUpdater.on('update-available', (i) => win.webContents.send('update', { state: 'available', version: i.version }));
autoUpdater.on('download-progress', (p) => win.webContents.send('update', { state: 'progress', percent: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', () => win.webContents.send('update', { state: 'ready' }));
autoUpdater.on('error', (e) => win.webContents.send('update', { state: 'error', message: String(e.message || e) }));
ipcMain.on('update-download', () => autoUpdater.downloadUpdate());
ipcMain.on('update-install', () => autoUpdater.quitAndInstall(true, true));

// --- Fichiers ---
ipcMain.handle('save-file', async (_e, { name, filters, data }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: name, filters });
  if (canceled) return null;
  fs.writeFileSync(filePath, typeof data === 'string' ? data : Buffer.from(data));
  return filePath;
});
ipcMain.handle('open-file', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    filters: [{ name: 'Projet Modeleur 3D', extensions: ['m3d'] }], properties: ['openFile'],
  });
  return canceled ? null : fs.readFileSync(filePaths[0], 'utf8');
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
