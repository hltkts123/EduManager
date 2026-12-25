const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('eduManagerStartupError', {
  retryStartup: () => ipcRenderer.invoke('app:retry-startup'),
  getErrorMessage: () => ipcRenderer.invoke('app:get-startup-error'),
  openLogsFolder: () => ipcRenderer.invoke('app:open-logs-folder'),
  getRecentBackendLogs: () => ipcRenderer.invoke('app:get-recent-backend-logs'),
});
