const { ipcRenderer } = require('electron');

document.querySelectorAll('button[data-pane]').forEach((button) => {
  button.addEventListener('click', () => ipcRenderer.send('openPrivacyPane', button.dataset.pane));
});
