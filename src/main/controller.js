const { ipcRenderer, shell, webUtils } = require('electron');
const path = require('path');

const { execFileSync } = require('child_process');

const { findAppFilesToRemove } = require('./index');

const dropZone = document.getElementById('drag-drop-zone');
const dropZoneText = document.getElementById('drag-drop-zone-text');
const dropZoneImage = document.getElementById('drag-drop-zone-image');
const fileList = document.getElementById('files-list');
const deleteButton = document.getElementById('delete-button');
const clearButton = document.getElementById('clear-button');
const loadingContainer = document.getElementById('loading-container');
const filesHeaderSubtitle = document.getElementById('files-header-subtitle');
const fdaBanner = document.getElementById('fda-banner');
const fdaGrantButton = document.getElementById('fda-grant');

const filesImage = '../../assets/img/files.svg';
const addFileImage = '../../assets/img/add_files.svg';

let globAppName = '';

const isValidApp = (appPath) => path.extname(appPath) === '.app';

const getSelectedFiles = () => [...document.querySelectorAll('input[name=checkbox]:checked')].map(
  (item) => item.value,
);

const removeChildren = (parent) => {
  while (parent.lastChild) {
    parent.removeChild(parent.lastChild);
  }
};

function clearList() {
  removeChildren(fileList);
  dropZoneText.innerHTML = 'Drag and Drop App Here';
  filesHeaderSubtitle.innerHTML = 'Related Files';
  filesHeaderSubtitle.title = '';
  dropZoneImage.src = addFileImage;
  deleteButton.disabled = true;
}

async function closeRunningApplication() {
  const script = 'on run argv\nif application (item 1 of argv) is running then quit application (item 1 of argv)\nend run';
  try {
    execFileSync('/usr/bin/osascript', ['-e', script, '--', globAppName], { timeout: 15000 });
  } catch (error) {
    // The app may refuse to quit or not be scriptable; removal still continues.
  }
}

function keepOnlyFailedItems(failedPaths) {
  const failed = new Set(failedPaths);
  [...fileList.children].forEach((row) => {
    const checkbox = row.querySelector('input[name=checkbox]');
    if (checkbox && checkbox.checked && !failed.has(checkbox.value)) row.remove();
  });
  filesHeaderSubtitle.textContent = `${failed.size} item${failed.size === 1 ? '' : 's'} not removed`;
}

async function moveFilesToTrash() {
  loadingContainer.style.display = 'flex';
  try {
    await closeRunningApplication();
    const result = await ipcRenderer.invoke('trashSelectedFiles', getSelectedFiles());
    if (result && result.failed && result.failed.length) {
      keepOnlyFailedItems(result.failed.map((f) => f.path));
    } else {
      clearList();
    }
  } catch (error) {
    ipcRenderer.send('handleError', error.message);
  } finally {
    loadingContainer.style.display = 'none';
  }
}

async function getBundleIdentifier(appName) {
  const script = 'on run argv\nreturn id of application (item 1 of argv)\nend run';
  return execFileSync('/usr/bin/osascript', ['-e', script, '--', appName]).toString().trim();
}

function appNameFromPath(appPath) {
  const pathArr = appPath.split('/');
  const appNameWithExt = pathArr[pathArr.length - 1];
  // remove .app extension
  return appNameWithExt.replace('.app', '');
}

function openInFinder(filePath) {
  shell.showItemInFolder(filePath);
}

function listItem(filePath, index) {
  const isEven = index % 2 === 0;
  const div = document.createElement('div');
  if (isEven) {
    div.classList.add('fileItem');
    div.classList.add('fileItem1');
  } else {
    div.classList.add('fileItem');
    div.classList.add('fileItem2');
  }

  // create checkbox
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'checkbox';
  checkbox.name = 'checkbox';
  checkbox.value = filePath;
  checkbox.checked = true;
  checkbox.style.display = 'inline-block';

  const appNameLabel = document.createElement('p');
  appNameLabel.classList.add('fileItemAppName');

  const filePathLabel = document.createElement('label');
  filePathLabel.htmlFor = 'checkbox';
  filePathLabel.classList.add('fileItemPathLabel');

  appNameLabel.appendChild(document.createTextNode(filePath.split('/').slice(-1)));
  filePathLabel.appendChild(document.createTextNode(filePath.split('/').slice(0, -1).join('/')));

  const viewInFinderBtn = document.createElement('a');
  viewInFinderBtn.addEventListener('click', () => openInFinder(filePath));
  viewInFinderBtn.style.float = 'right';
  viewInFinderBtn.classList.add('fa-regular');
  viewInFinderBtn.classList.add('fa-folder-open');

  div.append(checkbox);
  div.append(appNameLabel);
  div.append(viewInFinderBtn);
  div.append(document.createElement('br'));
  div.append(filePathLabel);
  fileList.appendChild(div);
}

async function appSelectionHandler(appPath) {
  loadingContainer.style.display = 'flex';
  clearList();
  try {
    if (isValidApp(appPath)) {
      globAppName = appNameFromPath(appPath);
      const bundleId = await getBundleIdentifier(globAppName);
      // Electron's native getFileIcon crashes its worker on macOS 26.
      // Use the bundled icon: native fatal errors cannot be caught in JavaScript.
      dropZoneImage.src = filesImage;

      const appFiles = await findAppFilesToRemove(globAppName, bundleId);
      appFiles.forEach((filePath, i) => {
        listItem(filePath, i);
      });

      dropZoneText.textContent = globAppName;
      const unavailable = appFiles.unavailableFolders || [];
      filesHeaderSubtitle.textContent = `${appFiles.length} Files Found${unavailable.length ? ' (some folders unavailable)' : ''}`;
      filesHeaderSubtitle.title = unavailable.length
        ? `Not scanned: ${unavailable.join(', ')}` : '';
      clearButton.style.display = 'block';
      deleteButton.disabled = false;
    } else {
      ipcRenderer.send('handleError', 'Selected file is not a valid app');
    }
  } catch (error) {
    clearList();
    ipcRenderer.send('handleError', error.message);
  } finally {
    loadingContainer.style.display = 'none';
  }
}

async function openAppSelector() {
  loadingContainer.style.display = 'flex';
  const selectedApp = await ipcRenderer.invoke('selectAppFromFinder');
  if (selectedApp) appSelectionHandler(selectedApp);
  else loadingContainer.style.display = 'none';
}

deleteButton.addEventListener('click', async () => {
  const selectedFiles = getSelectedFiles();

  const confirmDialogResp = await ipcRenderer.invoke(
    'confirmDialog',
    'Are you sure?',
    `${selectedFiles.length} files will be moved to trash`,
  );

  if (confirmDialogResp.response === 0) {
    moveFilesToTrash();
  }
});

clearButton.addEventListener('click', () => {
  clearList();
});

dropZone.addEventListener('click', openAppSelector);

dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  event.stopPropagation();

  const { files } = event.dataTransfer;

  Object.keys(files).forEach((f) => {
    // Using the path attribute to get absolute file path
    appSelectionHandler(webUtils.getPathForFile(files[`${f}`]));
  });
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
});

// Full Disk Access: shown at the top while it is off, with live status.
async function refreshPermissionBanner() {
  try {
    const status = await ipcRenderer.invoke('permissionStatus');
    fdaBanner.hidden = status.fullDiskAccess;
  } catch (error) {
    fdaBanner.hidden = true;
  }
}

fdaGrantButton.addEventListener('click', () => {
  ipcRenderer.send('openPrivacyPane', 'fullDiskAccess');
});

window.addEventListener('focus', refreshPermissionBanner);
setInterval(() => {
  if (!fdaBanner.hidden) refreshPermissionBanner();
}, 2000);
refreshPermissionBanner();
