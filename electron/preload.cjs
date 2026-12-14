// Seule porte entre la page et Electron : héberger une partie.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('conqueror', {
  host: (seed) => ipcRenderer.invoke('host', seed),
});
