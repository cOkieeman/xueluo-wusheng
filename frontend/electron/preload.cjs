const { contextBridge, ipcRenderer } = require('electron');

let subCounter = 0;

contextBridge.exposeInMainWorld('xueluoDesktop', {
  isElectron: true,
  platform: process.platform,

  health: () => ipcRenderer.invoke('xueluo:health'),

  rpc: (method, args = []) => ipcRenderer.invoke('xueluo:rpc', method, args),

  listModels: (input) => ipcRenderer.invoke('xueluo:list-models', input),

  getBuiltinModelStatus: () => ipcRenderer.invoke('xueluo:builtin-status'),

  activateBuiltinModel: (profileId) => ipcRenderer.invoke('xueluo:activate-builtin', profileId),

  exportDiagnostics: (campaignId) => ipcRenderer.invoke('xueluo:diagnostics:export', campaignId),

  subscribeEvents: (campaignId, afterCursor, onEvent) => {
    const subId = `sub_${++subCounter}_${Date.now().toString(36)}`;
    const channel = `xueluo:event:${subId}`;
    const listener = (_evt, payload) => {
      try {
        onEvent(payload);
      } catch {
        // ignore listener exception
      }
    };
    ipcRenderer.on(channel, listener);
    void ipcRenderer.invoke('xueluo:subscribe', subId, campaignId, afterCursor);
    return () => {
      ipcRenderer.removeListener(channel, listener);
      void ipcRenderer.invoke('xueluo:unsubscribe', subId);
    };
  },

  windowControl: {
    minimize: () => ipcRenderer.invoke('xueluo:win:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('xueluo:win:toggle-maximize'),
    close: () => ipcRenderer.invoke('xueluo:win:close'),
    toggleAlwaysOnTop: () => ipcRenderer.invoke('xueluo:win:toggle-pin'),
    getWindowState: () => ipcRenderer.invoke('xueluo:win:state'),
    onWindowStateChange: (cb) => {
      const listener = (_evt, state) => cb(state);
      ipcRenderer.on('xueluo:win:state-changed', listener);
      return () => ipcRenderer.removeListener('xueluo:win:state-changed', listener);
    }
  },

  files: {
    saveText: (opts) => ipcRenderer.invoke('xueluo:fs:save-text', opts),
    saveBinary: (opts) => ipcRenderer.invoke('xueluo:fs:save-binary', opts),
    openText: (opts) => ipcRenderer.invoke('xueluo:fs:open-text', opts),
    openDataFolder: () => ipcRenderer.invoke('xueluo:fs:open-data-folder')
  }
});
