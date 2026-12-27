const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
const http = require('http');
const net = require('net');

let mainWindow;
let activePort = 3000;

// Automatically ek khali port dhoondhne ka function
function getFreePort(startPort) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => resolve(getFreePort(startPort + 1)));
    server.listen(startPort, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function createWindow(port) {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    backgroundColor: '#121214',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  mainWindow.setMenuBarVisibility(false);

  // Prevent bare Alt key press from ever stealing focus to native window menu bar (Photoshop behavior!)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'Alt' && !input.control && !input.meta) {
      // Allow Alt to reach renderer (for eyedropper/modifiers) while stopping native Windows menu activation
      mainWindow.setMenuBarVisibility(false);
    }
  });

  mainWindow.maximize();
  mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function waitForServer(port, callback) {
  let attempts = 0;
  const interval = setInterval(() => {
    attempts++;
    http.get(`http://127.0.0.1:${port}`, (res) => {
      if (res.statusCode === 200 || res.statusCode === 304) {
        clearInterval(interval);
        callback(port);
      }
    }).on('error', () => {
      if (attempts > 30) {
        clearInterval(interval);
        if (!mainWindow) {
          mainWindow = new BrowserWindow({
            width: 1400,
            height: 900,
            icon: path.join(__dirname, 'icon.ico'),
            autoHideMenuBar: true,
            backgroundColor: '#121214'
          });
          mainWindow.maximize();
          mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
        }
      }
    });
  }, 200);
}

app.whenReady().then(async () => {
  // Pehle free port check karega (3000 busy hua toh 3001, 3002... le lega)
  activePort = await getFreePort(3000);
  process.env.PORT = String(activePort);
  process.env.NODE_ENV = 'production';

  try {
    require(path.join(__dirname, '../dist-server/server.cjs'));
  } catch (err) {
    console.error('Server start error:', err);
  }

  waitForServer(activePort, createWindow);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
