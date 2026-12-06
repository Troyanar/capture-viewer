'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

let win;
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { return {}; } };
const folder = () => {
  const f = readCfg().folder || path.join(app.getPath('videos'), 'Capture Viewer');
  fs.mkdirSync(f, { recursive: true });
  return f;
};

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  const ok = ['media', 'audioCapture', 'videoCapture', 'speaker-selection', 'fullscreen', 'window-management'];
  const own = url => url.startsWith('file://');
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(ok.includes(perm) && own(d.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => ok.includes(perm) && (origin.startsWith('file://') || own(wc?.getURL() || '')));

  win = new BrowserWindow({
    width: 1280, height: 720, show: false, backgroundColor: '#000', title: 'Capture Viewer', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.on('page-title-updated', e => e.preventDefault());
  win.maximize(); win.show();
  win.loadFile('viewer.html');

  ipcMain.handle('saveChunk', (e, name, bytes, first) => {
    const f = path.join(folder(), path.basename(String(name)));
    first ? fs.writeFileSync(f, bytes) : fs.appendFileSync(f, bytes);
    return f;
  });
  ipcMain.handle('getFolder', () => folder());
  ipcMain.handle('pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: folder() });
    if (r.canceled) return folder();
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(cfgFile(), JSON.stringify({ ...readCfg(), folder: r.filePaths[0] }));
    return r.filePaths[0];
  });
  ipcMain.handle('openFolder', () => shell.openPath(folder()));
  ipcMain.handle('setAlwaysOnTop', (e, on) => { win.setAlwaysOnTop(!!on); return win.isAlwaysOnTop(); });
  ipcMain.handle('isAlwaysOnTop', () => win.isAlwaysOnTop());
  ipcMain.handle('setFullScreen', (e, on) => { win.setFullScreen(!!on); return win.isFullScreen(); });
  ipcMain.handle('toggleFullScreen', () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
  ipcMain.handle('state', () => ({ maximized: win.isMaximized(), fullscreen: win.isFullScreen(), onTop: win.isAlwaysOnTop(), bounds: win.getBounds(), folder: folder() }));
});

app.on('window-all-closed', () => app.quit());
