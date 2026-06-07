const { contextBridge, ipcRenderer } = require('electron');
const { Readability } = require('@mozilla/readability');

contextBridge.exposeInMainWorld('api', {
  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  toggleFullScreen: () => ipcRenderer.send('window-fullscreen'),

  // Material selection & Explorer
  selectFile: () => ipcRenderer.invoke('select-file-dialog'),
  selectDirectory: () => ipcRenderer.invoke('select-directory-dialog'),
  scanDirectory: (dirPath) => ipcRenderer.invoke('scan-directory', dirPath),

  // Local database CRUD
  dbGet: () => ipcRenderer.invoke('db-get'),
  dbSave: (data) => ipcRenderer.invoke('db-save', data),

  // Network helpers for Reader Mode (bypasses CORS)
  fetchHtml: (url) => ipcRenderer.invoke('fetch-html', url),

  // Parsing webpage content into Reader Mode structure using mozilla readability
  parseReaderMode: (html) => {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      
      // Let's fix relative image urls and links to resolve properly before extracting.
      // Readability handles links inside content, but absolute paths make images render correctly.
      const reader = new Readability(doc);
      const article = reader.parse();
      return article; // Returns { title, byline, content, textContent, length, excerpt, siteName }
    } catch (e) {
      console.error('Error parsing reader mode:', e);
      return null;
    }
  },

  // Listen to fullscreen changes from main process
  onFullScreenChange: (callback) => {
    ipcRenderer.on('fullscreen-state', (event, state) => callback(state));
  }
});
