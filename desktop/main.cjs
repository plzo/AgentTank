'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, protocol } = require('electron');
protocol.registerSchemesAsPrivileged([{ scheme: 'ricochet', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const fs = require('node:fs/promises');
const { existsSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { initializeBotFolder, listBotSources, resolveBotFolder } = require('./bot-store.cjs');
const { isTrustedSender, secureSession } = require('./security.cjs');

app.setName('Ricochet');
if (process.platform === 'win32') app.setAppUserModelId('com.agenttank.ricochet');
const appRoot = path.resolve(__dirname, '..');
const indexFile = path.join(appRoot, 'index.html');
const indexURL = 'ricochet://app/index.html';
if (!app.isPackaged) {
  // Development must not scatter Chromium caches or profiles outside local-only.
  const developmentData = path.join(appRoot, 'local-only', 'app-data');
  mkdirSync(developmentData, { recursive: true });
  const developmentSession = path.join(developmentData, 'session');
  mkdirSync(developmentSession, { recursive: true });
  app.setPath('userData', developmentData);
  app.setPath('sessionData', developmentSession);
  app.setAppLogsPath(path.join(developmentData, 'logs'));
  const crashDumps = path.join(developmentData, 'crash-dumps');
  mkdirSync(crashDumps, { recursive: true });
  app.setPath('crashDumps', crashDumps);
} else if (!existsSync(path.join(path.dirname(app.getPath('exe')), 'ricochet-installed'))) {
  // A ZIP remains genuinely portable: profiles and caches travel beside its EXE.
  const portableData = path.join(path.dirname(app.getPath('exe')), 'data');
  try {
    mkdirSync(portableData, { recursive: true });
    const portableSession = path.join(portableData, 'session');
    mkdirSync(portableSession, { recursive: true });
    app.setPath('userData', portableData);
    app.setPath('sessionData', portableSession);
    app.setAppLogsPath(path.join(portableData, 'logs'));
    const crashDumps = path.join(portableData, 'crash-dumps');
    mkdirSync(crashDumps, { recursive: true });
    app.setPath('crashDumps', crashDumps);
  } catch (error) {
    dialog.showErrorBox('Ricochet 无法启动', `便携版需要可写文件夹，请将解压目录移到可写位置后重试。\n${error.message}`);
    app.exit(1);
  }
}
let mainWindow;
let botFolder;
let folderInitialization;
let pendingList;

function assertTrusted(event) {
  if (!isTrustedSender(event, mainWindow?.webContents, indexFile)) {
    throw new Error('已拒绝来自非主窗口的请求。');
  }
}

async function prepareBots() {
  const executableDirectory = path.dirname(app.getPath('exe'));
  const installed = app.isPackaged && await fs.access(path.join(executableDirectory, 'ricochet-installed'))
    .then(() => true, () => false);
  botFolder = resolveBotFolder({
    isPackaged: app.isPackaged,
    installed,
    executableDirectory,
    projectDirectory: appRoot,
    userDataDirectory: app.getPath('userData'),
  });
  if (installed) {
    await initializeBotFolder({ bundledFolder: path.join(executableDirectory, 'bot'), userFolder: botFolder });
  } else {
    await fs.mkdir(botFolder, { recursive: true });
  }
}

function registerIpc() {
  ipcMain.handle('arena:list-bots', async event => {
    assertTrusted(event);
    if (!pendingList) {
      pendingList = (async () => {
        try { await folderInitialization; }
        catch (error) { return { bots: [], folder: botFolder || '', errors: [`无法准备 Bot 文件夹：${error.message}`] }; }
        return listBotSources(botFolder);
      })().finally(() => { pendingList = undefined; });
    }
    return pendingList;
  });
  ipcMain.handle('arena:open-bot-folder', async event => {
    assertTrusted(event);
    await folderInitialization;
    const error = await shell.openPath(botFolder);
    if (error) throw new Error(`无法打开 Bot 文件夹：${error}`);
  });
  ipcMain.handle('arena:get-version', event => {
    assertTrusted(event);
    return app.getVersion();
  });
}

function createWindow() {
  const window = new BrowserWindow({
    title: 'Ricochet · 回响坦克',
    width: 1480,
    height: 940,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#0b1220',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
    },
  });
  mainWindow = window;
  window.removeMenu();
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-frame-navigate', event => event.preventDefault());
  contents.on('will-redirect', event => event.preventDefault());
  contents.on('will-attach-webview', event => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined; });
  const smokeFile = !app.isPackaged && process.env.RICOCHET_SMOKE_RESULT;
  if (smokeFile) {
    const timeout = setTimeout(() => app.exit(1), 20000);
    contents.once('did-finish-load', async () => {
      try {
        const workerURL = 'ricochet://app/src/bot-worker.js';
        const probe = `(async () => {
          const api = window.arenaDesktop;
          const listed = await api.listBots();
          const worker = await new Promise(resolve => {
            const instance = new Worker(${JSON.stringify(workerURL)}, { type: 'module' });
            const timer = setTimeout(() => { instance.terminate(); resolve({ error: 'Worker timeout' }); }, 7000);
            instance.onmessage = event => { clearTimeout(timer); instance.terminate(); resolve(event.data); };
            instance.onerror = event => { clearTimeout(timer); instance.terminate(); resolve({ error: event.message }); };
            instance.postMessage({ type: 'init', tanks: [], seed: 1,
              source: 'export default { createAgent() { return { update() { return {} } }; } };' });
          });
          return { title: document.title, version: await api.getVersion(), botCount: listed.bots.length,
            botFolder: listed.folder, errors: listed.errors, worker, nodeInRenderer: typeof process };
        })()`;
        const result = await contents.executeJavaScript(probe);
        await fs.mkdir(path.dirname(smokeFile), { recursive: true });
        await fs.writeFile(smokeFile, JSON.stringify(result, null, 2));
        clearTimeout(timeout);
        app.exit(result.worker?.type === 'ready' && result.nodeInRenderer === 'undefined' && result.botCount > 0 ? 0 : 1);
      } catch (error) {
        await fs.writeFile(smokeFile, JSON.stringify({ error: error.message })).catch(() => {});
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  }
  window.loadURL(indexURL).catch(error => {
    dialog.showErrorBox('Ricochet 无法启动', `无法加载游戏界面：${error.message}`);
    app.quit();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(() => {
    secureSession(require('electron').session.defaultSession, appRoot);
    folderInitialization = prepareBots();
    // The list IPC returns a readable error instead of leaving initialization rejected.
    folderInitialization.catch(() => {});
    registerIpc();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch(error => {
    dialog.showErrorBox('Ricochet 无法启动', error.message);
    app.quit();
  });
}
app.on('window-all-closed', () => app.quit());
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});
