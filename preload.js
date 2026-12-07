const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('svirac', {
  openFiles: () => ipcRenderer.invoke('open-files'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  readFile: (p) => ipcRenderer.invoke('read-file', p),
  pathForFile: (f) => webUtils.getPathForFile(f),
  win: (action, arg) => ipcRenderer.send('win', action, arg),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  initialPaths: () => ipcRenderer.invoke('initial-paths'),
  onOpenPaths: (cb) => ipcRenderer.on('open-paths', (_e, paths) => cb(paths)),
});
