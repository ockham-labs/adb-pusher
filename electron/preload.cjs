const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  listDevices: () => ipcRenderer.invoke('adb:devices'),

  pushFiles: (deviceId, localPaths, destPath) =>
    ipcRenderer.invoke('adb:push', { deviceId, localPaths, destPath }),

  cancelPush: () => ipcRenderer.invoke('adb:cancel-push'),

  pullFiles: (deviceId, items) => ipcRenderer.invoke('adb:pull', { deviceId, items }),

  cancelPull: () => ipcRenderer.invoke('adb:cancel-pull'),

  selectFiles: () => ipcRenderer.invoke('dialog:selectFiles'),

  selectSaveFile: (defaultName) => ipcRenderer.invoke('dialog:selectSaveFile', { defaultName }),

  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),

  getSettings: () => ipcRenderer.invoke('settings:get'),

  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),

  listDir: (deviceId, dirPath) => ipcRenderer.invoke('adb:listdir', { deviceId, dirPath }),

  mkdir: (deviceId, dirPath) => ipcRenderer.invoke('adb:mkdir', { deviceId, dirPath }),

  deleteEntry: (deviceId, targetPath) => ipcRenderer.invoke('adb:delete', { deviceId, targetPath }),

  onPushProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('adb:push-progress', listener);
    return () => ipcRenderer.removeListener('adb:push-progress', listener);
  },

  onPullProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('adb:pull-progress', listener);
    return () => ipcRenderer.removeListener('adb:pull-progress', listener);
  },

  // Electron 32+ requires webUtils.getPathForFile instead of File.path
  getPathForFile: (file) => {
    if (webUtils && webUtils.getPathForFile) {
      return webUtils.getPathForFile(file);
    }
    return file.path; // fallback for older Electron
  }
});
