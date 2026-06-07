const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
const DB_PATH = path.join(__dirname, 'study_db.json');

// Initialize database if not exists
function readDatabase() {
  if (!fs.existsSync(DB_PATH)) {
    const defaultDb = {
      directories: [],
      materials: [],
      annotations: {} // Keyed by file path/hash, stores drawings/notes
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(defaultDb, null, 2), 'utf-8');
    return defaultDb;
  }
  try {
    const data = fs.readFileSync(DB_PATH, 'utf-8');
    return JSON.parse(data);
  } catch (e) {
    console.error('Failed to read database, returning default:', e);
    return { directories: [], materials: [], annotations: {} };
  }
}

function writeDatabase(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('Failed to write database:', e);
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 850,
    minWidth: 900,
    minHeight: 600,
    title: 'ScholarSpace',
    icon: path.join(__dirname, 'icon.png'),
    frame: false, // Frameless for modern Windows native titlebar styling
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false, // Disable sandbox so preload can load third-party dependencies like readability
      webviewTag: true // Allow <webview> for loading external web materials
    }
  });

  mainWindow.loadFile('index.html');

  // Open dev tools if running in development mode
  // mainWindow.webContents.openDevTools();

  mainWindow.on('enter-full-screen', () => {
    mainWindow.webContents.send('fullscreen-state', true);
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow.webContents.send('fullscreen-state', false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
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

// IPC Window Actions
ipcMain.on('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on('window-close', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.on('window-fullscreen', () => {
  if (mainWindow) {
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  }
});

// IPC File and Folder Actions
ipcMain.handle('select-file-dialog', async () => {
  try {
    const result = await dialog.showOpenDialog({
      title: 'Select PDF Study Material',
      properties: ['openFile'],
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }]
    });
    
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    
    const filePath = result.filePaths[0];
    return {
      path: filePath,
      name: path.basename(filePath)
    };
  } catch (err) {
    console.error('Error showing open file dialog:', err);
    return null;
  }
});

ipcMain.handle('select-directory-dialog', async () => {
  try {
    const result = await dialog.showOpenDialog({
      title: 'Select Study Materials Folder',
      properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    
    const dirPath = result.filePaths[0];
    return {
      path: dirPath,
      name: path.basename(dirPath)
    };
  } catch (err) {
    console.error('Error showing open directory dialog:', err);
    return null;
  }
});

// Recursively scan directory for PDF and text files (returning a hierarchical tree)
function scanDirectoryRecursive(dirPath, baseDir) {
  const items = [];
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      
      // Skip hidden files/directories (like .git, .gemini, etc.)
      if (entry.name.startsWith('.')) continue;

      if (entry.isDirectory()) {
        const children = scanDirectoryRecursive(fullPath, baseDir);
        // Only include folder if it contains matching files/folders inside it
        if (children.length > 0) {
          items.push({
            name: entry.name,
            isDirectory: true,
            relativePath: path.relative(baseDir, fullPath),
            absolutePath: fullPath,
            children: children
          });
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.pdf' || ext === '.txt' || ext === '.md') {
          items.push({
            name: entry.name,
            isDirectory: false,
            relativePath: path.relative(baseDir, fullPath),
            absolutePath: fullPath,
            ext: ext
          });
        }
      }
    }
  } catch (err) {
    console.error(`Error scanning path ${dirPath}:`, err);
  }

  // Sort subfolders first, then files alphabetically
  items.sort((a, b) => {
    if (a.isDirectory && !b.isDirectory) return -1;
    if (!a.isDirectory && b.isDirectory) return 1;
    return a.name.localeCompare(b.name);
  });

  return items;
}

ipcMain.handle('scan-directory', async (event, dirPath) => {
  if (!fs.existsSync(dirPath)) return [];
  return scanDirectoryRecursive(dirPath, dirPath);
});

// Database CRUD Operations
ipcMain.handle('db-get', async () => {
  return readDatabase();
});

ipcMain.handle('db-save', async (event, newData) => {
  return writeDatabase(newData);
});

// Fetch webpage HTML directly to avoid CORS issues in Reader View
ipcMain.handle('fetch-html', async (event, url) => {
  try {
    // Basic validation
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      throw new Error('Invalid URL protocol');
    }
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const html = await response.text();
    return { success: true, html };
  } catch (error) {
    console.error(`Error fetching URL (${url}):`, error);
    return { success: false, error: error.message };
  }
});
