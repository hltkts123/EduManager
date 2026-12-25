const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('eduManagerDesktop', {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getBootstrapToken: () => ipcRenderer.invoke('app:get-bootstrap-token'),
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external', url),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
});

