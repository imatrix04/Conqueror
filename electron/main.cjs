const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { startServer, localAddresses, DEFAULT_PORT } = require('./server.cjs');

const DIST = path.join(__dirname, '..', 'dist');
let server;

ipcMain.handle('host', async (_event, seed) => {
  await server?.close();
  server = undefined;
  try {
    server = await startServer({ seed, root: DIST, port: DEFAULT_PORT });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    return { error: `Le port ${DEFAULT_PORT} est déjà utilisé : une partie est peut-être déjà hébergée sur ce PC.` };
  }
  return { port: server.port, addresses: localAddresses() };
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    title: 'Conqueror',
    autoHideMenuBar: true,
    backgroundColor: '#a6cdea',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  });
  window.loadFile(path.join(DIST, 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
