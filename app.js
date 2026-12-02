// Modules to control application life and create native browser window
const {
  app, Menu, BrowserWindow, dialog, ipcMain, shell, session,
} = require('electron');

const path = require('path');
const { issuesURL } = require('./utils/constants');
const {
  trashPaths, finderTrash, adminTrash, receiptsFor,
} = require('./src/main/trash');

const PRIVACY_PANES = {
  appManagement: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  fullDiskAccess: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
};

const env = process.env.NODE_ENV;
if (env === 'development') {
  // eslint-disable-next-line
  require('electron-reload')(__dirname, {
    electron: path.join(__dirname, 'node_modules', '.bin', 'electron'),
    hardResetMethod: 'exit',
  });
}

let mainWindow;

function createWindow() {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 500,
    titleBarStyle: 'hidden',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  // and load the main/index.html of the app.
  mainWindow.loadFile('src/main/index.html');

  if (env === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

function createAboutWindow() {
  const aboutWindow = new BrowserWindow({
    width: 500,
    height: 400,
    titleBarStyle: 'hidden',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  aboutWindow.loadFile('src/about/index.html');

  if (env === 'development') {
    aboutWindow.webContents.openDevTools();
  }

  aboutWindow.webContents.on('did-finish-load', () => {
    aboutWindow.webContents.send('appVersion', app.getVersion());
  });
}

function createPermissionErrorWindow() {
  const permissionErrorWindow = new BrowserWindow({
    width: 520,
    height: 560,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  permissionErrorWindow.loadFile('src/permissions/index.html');

  if (env === 'development') {
    permissionErrorWindow.webContents.openDevTools();
  }
}

const mainMenuTemplate = [
  {
    label: app.name,
    submenu: [
      {
        label: 'About',
        click() {
          createAboutWindow();
        },
      },
      {
        label: 'Quit',
        accelerator: 'Cmd+Q',
        click() {
          app.quit();
        },
      },
    ],
  },
  {
    label: 'Help',
    submenu: [
      {
        label: 'Report Issue',
        click() {
          shell.openExternal(issuesURL);
        },
      },
      {
        label: 'Permissions',
        click() {
          createPermissionErrorWindow();
        },
      },
      {
        label: 'Open Dev Tools',
        accelerator: 'Cmd+Alt+I',
        click() {
          mainWindow.webContents.openDevTools();
        },
      },
    ],
  },
];

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (navigationEvent, url) => {
    if (!url.startsWith('file://')) navigationEvent.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.whenReady().then(() => {
  // Bundled UI assets only; no HTTP resources, WebSockets, telemetry, or update calls.
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => callback({ cancel: true }),
  );
  createWindow();

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  const mainMenu = Menu.buildFromTemplate(mainMenuTemplate);
  Menu.setApplicationMenu(mainMenu);
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function handleError(message) {
  try {
    dialog.showErrorBox(
      'An error occurred',
      message,
    );
  } catch (err) {
    console.error(err);
  }
}

ipcMain.on('handleError', (e, message) => {
  handleError(message);
});

ipcMain.handle('selectAppFromFinder', async () => {
  try {
    const selection = await dialog.showOpenDialog({
      defaultPath: '/Applications',
      buttonLabel: 'Select',
      filters: [
        { name: 'Apps', extensions: ['.app'] },
      ],
      properties: ['openFile'],
    });

    if (!selection.canceled) {
      return selection.filePaths[0];
    }
    return false;
  } catch (err) {
    console.error(err);
    handleError(err.message);
    return err;
  }
});

ipcMain.handle('confirmDialog', async (e, message, detail) => {
  try {
    console.log(detail);
    return dialog.showMessageBox({
      message,
      detail,
      type: 'question',
      buttons: ['Yes', 'No'],
    });
  } catch (err) {
    console.error(err);
    handleError(err.message);
    return err;
  }
});

ipcMain.on('openURL', async (e, url) => {
  try {
    shell.openExternal(url);
  } catch (err) {
    console.error(err);
    handleError(err.message);
  }
});

ipcMain.on('openPrivacyPane', (e, key) => {
  if (Object.prototype.hasOwnProperty.call(PRIVACY_PANES, key)) {
    shell.openExternal(PRIVACY_PANES[key]);
  }
});

async function offerToForgetReceipts(receipts) {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    message: 'Remove the installer record too?',
    detail: 'This app was installed with an installer package. macOS still lists it as installed '
      + `(${receipts.join(', ')}). Removing the record needs your administrator password. `
      + 'Files are not affected.',
    buttons: ['Remove Record', 'Skip'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  try {
    const { failedReceipts } = await adminTrash([], receipts);
    if (failedReceipts.length) handleError(`Could not remove the installer record: ${failedReceipts.join(', ')}`);
  } catch (err) {
    // Canceled password prompt: nothing to report.
  }
}

async function reportFailures(failed) {
  const list = failed.slice(0, 8)
    .map((f) => (f.error ? `• ${f.path}\n   ${f.error}` : `• ${f.path}`)).join('\n');
  const more = failed.length > 8 ? `\n…and ${failed.length - 8} more` : '';
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    message: `${failed.length} item${failed.length === 1 ? '' : 's'} could not be moved to the Trash`,
    detail: `${list}${more}\n\nIf macOS blocked App Eraser, allow it under Privacy & Security → App Management `
      + '(for apps) or Full Disk Access (for protected folders), then try again.',
    buttons: ['Open Privacy & Security', 'OK'],
    defaultId: 1,
    cancelId: 1,
  });
  if (response === 0) shell.openExternal(PRIVACY_PANES.appManagement);
}

ipcMain.handle('trashSelectedFiles', async (event, paths) => {
  if (!Array.isArray(paths) || !paths.every((item) => typeof item === 'string' && path.isAbsolute(item))) {
    throw new Error('Invalid file selection');
  }
  // Receipts must be read while the app bundle still exists.
  const appPaths = paths.filter((p) => p.endsWith('.app'));
  const receiptLists = await Promise.all(appPaths.map((p) => receiptsFor(p)));
  const receiptsByApp = new Map(appPaths.map((p, i) => [p, receiptLists[i]]));

  // Each item is tried on its own; one failure no longer stops the rest.
  const result = await trashPaths(paths, {
    trashItem: (p) => shell.trashItem(p),
    finderTrash,
    adminTrash: async (pending) => adminTrash(pending),
  });

  const receipts = [...new Set(result.trashed.flatMap((p) => receiptsByApp.get(p) || []))];
  if (receipts.length) await offerToForgetReceipts(receipts);
  if (result.failed.length && !result.canceled) await reportFailures(result.failed);
  return result;
});
