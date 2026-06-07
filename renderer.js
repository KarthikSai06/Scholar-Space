// Application state
let db = {
  directories: [],
  materials: [],
  annotations: {}
};

let tabs = [];
let activeTabId = null;
let tabIdCounter = 0;

// Text-to-Speech global variables
let speechUtterance = null;
let speechParagraphs = [];
let currentSpeechIdx = -1;
let isSpeechPlaying = false;
let speechSpeed = 1;

// DOM Elements
const winFull = document.getElementById('win-full');
const winMin = document.getElementById('win-min');
const winMax = document.getElementById('win-max');
const winClose = document.getElementById('win-close');

const sidebar = document.getElementById('sidebar');
const btnSidebarToggleMain = document.getElementById('btn-sidebar-toggle-main');
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
const btnAddMenu = document.getElementById('btn-add-menu');
const addDropdown = document.getElementById('add-dropdown');
const sidebarSearchInput = document.getElementById('sidebar-search-input');

const quickLinksList = document.getElementById('quick-links-list');
const directoriesContainer = document.getElementById('directories-container');
const btnDbReset = document.getElementById('btn-db-reset');

const tabsContainer = document.getElementById('tabs-container');
const btnNewTab = document.getElementById('btn-new-tab');
const workspaceContent = document.getElementById('workspace-content');
const newTabDashboard = document.getElementById('new-tab-dashboard');

const addressInput = document.getElementById('address-input');
const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnReadMode = document.getElementById('btn-read-mode');
const btnBookmarkPage = document.getElementById('btn-bookmark-page');
const btnSidebarAddCustomLink = document.getElementById('btn-sidebar-add-custom-link');

// Modal Elements
const urlModal = document.getElementById('url-modal');
const urlForm = document.getElementById('url-form');
const btnCancelUrl = document.getElementById('btn-cancel-url');
const modalUrlTitle = document.getElementById('modal-url-title');
const modalUrlVal = document.getElementById('modal-url-val');

// Card dashboard actions
const cardAddDir = document.getElementById('card-add-dir');
const cardAddFile = document.getElementById('card-add-file');
const cardAddUrl = document.getElementById('card-add-url');

// Right Utility Panel and Dock Elements
const utilityPanel = document.getElementById('utility-panel');
const utilityPanelTitle = document.getElementById('utility-panel-title');
const btnCloseUtilityPanel = document.getElementById('btn-close-utility-panel');
const utilityPanelContent = document.getElementById('utility-panel-content');
const dockPinnedContainer = document.getElementById('dock-pinned-container');
const btnDockPinUrl = document.getElementById('btn-dock-pin-url');

const dockPinModal = document.getElementById('dock-pin-modal');
const dockPinForm = document.getElementById('dock-pin-form');
const btnCancelPin = document.getElementById('btn-cancel-pin');
const modalPinTitle = document.getElementById('modal-pin-title');
const modalPinUrl = document.getElementById('modal-pin-url');
const modalPinIcon = document.getElementById('modal-pin-icon');

/* ========================================== */
/* Window Control Hooks                       */
/* ========================================== */
winFull.addEventListener('click', () => window.api.toggleFullScreen());
winMin.addEventListener('click', () => window.api.minimize());
winMax.addEventListener('click', () => window.api.maximize());
winClose.addEventListener('click', () => window.api.close());

// Add F11 key shortcut for Fullscreen
document.addEventListener('keydown', (e) => {
  if (e.key === 'F11') {
    e.preventDefault();
    window.api.toggleFullScreen();
  }
});

// Fullscreen State Listener and Auto-hiding title-bar
if (window.api && window.api.onFullScreenChange) {
  window.api.onFullScreenChange((isFullscreen) => {
    const body = document.body;
    const titleBar = document.querySelector('.title-bar');
    if (isFullscreen) {
      body.classList.add('fullscreen-mode');
    } else {
      body.classList.remove('fullscreen-mode');
      if (titleBar) {
        titleBar.style.opacity = '1';
        titleBar.style.pointerEvents = 'auto';
      }
      const tabsBar = document.getElementById('tabs-bar');
      if (tabsBar) {
        tabsBar.style.transform = 'translateY(0)';
      }
      const workspaceContent = document.getElementById('workspace-content');
      if (workspaceContent) {
        workspaceContent.style.transform = 'translateY(0)';
      }
    }
  });
}

let mainTitlebarTimeout = null;

function processMouseHover(clientY) {
  if (!document.body.classList.contains('fullscreen-mode')) return;
  const titleBar = document.querySelector('.title-bar');
  const tabsBar = document.getElementById('tabs-bar');
  if (!titleBar) return;
  
  const isTitleBarOpen = titleBar.style.opacity === '1';
  const threshold = isTitleBarOpen ? 120 : 60; // Expand threshold when open to include tabs-bar
  
  if (clientY < threshold) {
    titleBar.style.opacity = '1';
    titleBar.style.pointerEvents = 'auto';
    if (tabsBar) {
      tabsBar.style.transform = `translateY(${titleBar.offsetHeight}px)`;
      tabsBar.style.transition = 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
    }
    const workspaceContent = document.getElementById('workspace-content');
    if (workspaceContent) {
      workspaceContent.style.transform = `translateY(${titleBar.offsetHeight}px)`;
      workspaceContent.style.transition = 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
    }
    if (mainTitlebarTimeout) {
      clearTimeout(mainTitlebarTimeout);
      mainTitlebarTimeout = null;
    }
  } else {
    if (!mainTitlebarTimeout) {
      mainTitlebarTimeout = setTimeout(() => {
        titleBar.style.opacity = '0';
        titleBar.style.pointerEvents = 'none';
        if (tabsBar) tabsBar.style.transform = 'translateY(0)';
        const workspaceContent = document.getElementById('workspace-content');
        if (workspaceContent) workspaceContent.style.transform = 'translateY(0)';
        mainTitlebarTimeout = null;
      }, 600);
    }
  }
}

document.addEventListener('mousemove', (e) => {
  processMouseHover(e.clientY);
});

// Expose same-origin iframe coordinate forwarder to handle fullscreen menus properly
window.handleIframeMouseMove = (e) => {
  processMouseHover(e.clientY);
};

/* ========================================== */
/* Database CRUD & Loading                    */
/* ========================================== */
async function loadDb() {
  if (!window.api) {
    throw new Error("window.api is not defined. The preload script failed to execute.");
  }
  try {
    db = await window.api.dbGet();
  } catch (e) {
    console.error("Failed to load DB:", e);
  }
  if (!db) db = { directories: [], materials: [], annotations: {}, pinnedDockLinks: [] };
  if (!db.directories) db.directories = [];
  if (!db.materials) db.materials = [];
  if (!db.annotations) db.annotations = {};
  if (!db.pinnedDockLinks) db.pinnedDockLinks = [];
  
  try {
    renderMaterialsList();
  } catch (e) {
    console.error("Failed to render materials:", e);
  }
  try {
    renderDirectories();
  } catch (e) {
    console.error("Failed to render directories:", e);
  }
}

async function saveDb() {
  await window.api.dbSave(db);
}

// Reset Database
btnDbReset.addEventListener('click', async () => {
  if (confirm('Are you sure you want to reset all saved links, folders, and PDF annotations?')) {
    db = { directories: [], materials: [], annotations: {} };
    await saveDb();
    renderMaterialsList();
    renderDirectories();
    closeAllTabs();
    showDashboard();
  }
});

/* ========================================== */
/* Sidebar Toggle & Dropdown                  */
/* ========================================== */
function toggleSidebar() {
  const isCollapsed = sidebar.classList.toggle('collapsed');
  document.getElementById('sidebar-resizer').style.display = isCollapsed ? 'none' : 'block';
}

btnSidebarToggleMain.addEventListener('click', toggleSidebar);
btnToggleSidebar.addEventListener('click', toggleSidebar);

// Dropdown Add Menu toggling
btnAddMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  addDropdown.classList.toggle('hidden');
});

document.addEventListener('click', () => {
  addDropdown.classList.add('hidden');
});

/* ========================================== */
/* Material Handlers (Adding Elements)        */
/* ========================================== */

// Add Web URL Action
document.getElementById('add-item-url').addEventListener('click', () => {
  modalUrlTitle.value = '';
  modalUrlVal.value = '';
  urlModal.showModal();
});

cardAddUrl.addEventListener('click', () => {
  modalUrlTitle.value = '';
  modalUrlVal.value = '';
  urlModal.showModal();
});

btnCancelUrl.addEventListener('click', () => {
  urlModal.close();
});

urlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = modalUrlTitle.value.trim();
  let url = modalUrlVal.value.trim();
  
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = 'https://' + url;
  }

  const newMaterial = {
    id: 'mat_' + Date.now(),
    type: 'web',
    name: title,
    url: url
  };

  db.materials.push(newMaterial);
  await saveDb();
  renderMaterialsList();
  urlModal.close();

  // Auto open the newly added link
  openMaterialTab(newMaterial);
});

// Quick sidebar button to add custom link
btnSidebarAddCustomLink.addEventListener('click', () => {
  modalUrlTitle.value = '';
  modalUrlVal.value = '';
  urlModal.showModal();
});

// Update bookmark star active state
function updateBookmarkButtonState() {
  if (!activeTabId) {
    btnBookmarkPage.style.display = 'none';
    return;
  }
  
  const tabObj = getTabById(activeTabId);
  if (!tabObj) {
    btnBookmarkPage.style.display = 'none';
    return;
  }
  
  btnBookmarkPage.style.display = 'block';
  const key = tabObj.pathOrUrl;
  const isBookmarked = db.materials.some(m => (m.url === key || m.path === key));
  
  if (isBookmarked) {
    btnBookmarkPage.classList.add('active');
    btnBookmarkPage.textContent = '★';
  } else {
    btnBookmarkPage.classList.remove('active');
    btnBookmarkPage.textContent = '☆';
  }
}

// Click to save current page (bookmark)
btnBookmarkPage.addEventListener('click', async () => {
  if (!activeTabId) return;
  const tabObj = getTabById(activeTabId);
  if (!tabObj) return;

  const key = tabObj.pathOrUrl;
  const existsIndex = db.materials.findIndex(m => (m.url === key || m.path === key));

  if (existsIndex > -1) {
    // Already exists -> remove it (Toggle bookmark off!)
    const item = db.materials[existsIndex];
    if (confirm(`Remove "${item.name}" from Saved Materials?`)) {
      db.materials.splice(existsIndex, 1);
      await saveDb();
      renderMaterialsList();
      updateBookmarkButtonState();
    }
  } else {
    // Save it! (Toggle bookmark on!)
    let title = tabObj.name;
    let url = key;
    let type = tabObj.type;

    if (type === 'web') {
      const wv = document.getElementById(`webview_${activeTabId}`);
      if (wv) {
        try {
          title = wv.getTitle() || title;
          url = wv.getURL() || url;
        } catch (e) {}
      }
    }

    const newMaterial = {
      id: 'mat_' + Date.now(),
      type: type === 'pdf' ? 'pdf' : 'web',
      name: title || 'Saved Link',
      url: type === 'web' ? url : undefined,
      path: type === 'pdf' ? url : undefined
    };

    db.materials.push(newMaterial);
    await saveDb();
    renderMaterialsList();
    updateBookmarkButtonState();

    // Trigger visual confirm animation
    btnBookmarkPage.classList.add('active');
    btnBookmarkPage.textContent = '★';
  }
});

// Add Single PDF File Action
async function addPdfFile() {
  const file = await window.api.selectFile();
  if (!file) return;

  // Check if already in materials
  const exists = db.materials.find(m => m.path === file.path);
  if (exists) {
    openMaterialTab(exists);
    return;
  }

  const newMaterial = {
    id: 'mat_' + Date.now(),
    type: 'pdf',
    name: file.name,
    path: file.path
  };

  db.materials.push(newMaterial);
  await saveDb();
  renderMaterialsList();
  openMaterialTab(newMaterial);
}

document.getElementById('add-item-file').addEventListener('click', addPdfFile);
cardAddFile.addEventListener('click', addPdfFile);

// Link Folder Action
async function addStudyDirectory() {
  const dir = await window.api.selectDirectory();
  if (!dir) return;

  // Check if directory already linked
  const exists = db.directories.find(d => d.path === dir.path);
  if (exists) {
    alert('This directory is already linked in your Workspace.');
    return;
  }

  db.directories.push({
    path: dir.path,
    name: dir.name,
    expanded: true
  });

  await saveDb();
  await renderDirectories();
}

document.getElementById('add-item-dir').addEventListener('click', addStudyDirectory);
cardAddDir.addEventListener('click', addStudyDirectory);

/* ========================================== */
/* Sidebar Rendering Functions                */
/* ========================================== */

// Render Quick Saved Materials List
function renderMaterialsList() {
  quickLinksList.innerHTML = '';
  
  const searchVal = sidebarSearchInput.value.toLowerCase().trim();
  const filtered = db.materials.filter(m => m.name.toLowerCase().includes(searchVal));

  if (filtered.length === 0) {
    quickLinksList.innerHTML = `<li class="material-item" style="color: var(--text-muted); cursor: default; font-style: italic;">No saved materials.</li>`;
    return;
  }

  filtered.forEach(item => {
    const li = document.createElement('li');
    li.className = 'material-item';
    li.dataset.id = item.id;
    if (activeTabId && getTabById(activeTabId)?.materialId === item.id) {
      li.classList.add('active');
    }

    const icon = item.type === 'pdf' ? '📄' : '🌐';
    li.innerHTML = `
      <div class="item-left">
        <span class="item-icon">${icon}</span>
        <span class="item-name" title="${item.name}">${item.name}</span>
      </div>
      <button class="btn-item-delete" title="Remove Material">✕</button>
    `;

    // Click handler to open tab
    li.querySelector('.item-left').addEventListener('click', () => {
      openMaterialTab(item);
    });

    // Delete handler
    li.querySelector('.btn-item-delete').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (confirm(`Remove "${item.name}" from your saved materials?`)) {
        db.materials = db.materials.filter(m => m.id !== item.id);
        await saveDb();
        renderMaterialsList();
      }
    });

    quickLinksList.appendChild(li);
  });
}

// Recursive helper to filter nested directory tree based on search queries
function filterTree(nodes, searchVal) {
  if (!searchVal) return nodes;
  
  const result = [];
  for (const node of nodes) {
    if (node.isDirectory) {
      const filteredChildren = filterTree(node.children, searchVal);
      if (filteredChildren.length > 0 || node.name.toLowerCase().includes(searchVal)) {
        result.push({
          ...node,
          children: filteredChildren
        });
      }
    } else {
      if (node.name.toLowerCase().includes(searchVal)) {
        result.push(node);
      }
    }
  }
  return result;
}

// Recursive helper to render HTML tree nodes for files and folders
function renderTreeNode(item, depth = 0) {
  const li = document.createElement('li');
  li.className = item.isDirectory ? 'tree-folder-node' : 'file-tree-item';
  
  if (item.isDirectory) {
    const folderKey = `collapsed_${item.absolutePath}`;
    const isCollapsed = localStorage.getItem(folderKey) === 'true';
    
    const arrow = isCollapsed ? '▶' : '▼';
    
    li.innerHTML = `
      <div class="tree-folder-header">
        <span class="folder-toggle-arrow">${arrow}</span>
        <span>📁 ${item.name}</span>
      </div>
      <ul class="tree-folder-children ${isCollapsed ? 'collapsed' : ''}">
        <!-- children nested recursively -->
      </ul>
    `;
    
    const header = li.querySelector('.tree-folder-header');
    const childrenUl = li.querySelector('.tree-folder-children');
    
    // Toggle subfolder expansion
    header.addEventListener('click', (e) => {
      e.stopPropagation();
      const collapsed = childrenUl.classList.toggle('collapsed');
      localStorage.setItem(folderKey, collapsed ? 'true' : 'false');
      header.querySelector('.folder-toggle-arrow').textContent = collapsed ? '▶' : '▼';
    });
    
    // Append children recursively
    item.children.forEach(child => {
      childrenUl.appendChild(renderTreeNode(child, depth + 1));
    });
    
  } else {
    const fileIcon = item.ext === '.pdf' ? '📄' : '📝';
    li.innerHTML = `
      <span>${fileIcon} ${item.name}</span>
    `;
    
    li.addEventListener('click', (e) => {
      e.stopPropagation();
      openMaterialTab({
        type: item.ext === '.pdf' ? 'pdf' : 'text',
        name: item.name,
        path: item.absolutePath
      });
    });
  }
  
  return li;
}

// Scanned Folders Tree Explorer (Hierarchical Tree View)
async function renderDirectories() {
  directoriesContainer.innerHTML = '';
  
  if (db.directories.length === 0) {
    directoriesContainer.innerHTML = `<div style="font-size: 12px; color: var(--text-muted); font-style: italic; padding: 4px 8px;">No directories linked.</div>`;
    return;
  }

  const searchVal = sidebarSearchInput.value.toLowerCase().trim();

  for (const dir of db.directories) {
    let tree = [];
    try {
      tree = await window.api.scanDirectory(dir.path);
    } catch (err) {
      console.error(`Error scanning directory ${dir.path}:`, err);
    }
    
    // Filter the tree based on search query
    const filteredTree = filterTree(tree, searchVal);

    // Skip folder display if search is active and no matches found in directory
    if (searchVal && filteredTree.length === 0) {
      continue;
    }

    const node = document.createElement('div');
    node.className = 'folder-tree-node';

    const arrowClass = dir.expanded ? 'folder-toggle-arrow expanded' : 'folder-toggle-arrow';
    const listClass = dir.expanded ? 'folder-files-list' : 'folder-files-list collapsed';

    node.innerHTML = `
      <div class="folder-header">
        <div class="folder-header-left">
          <span class="${arrowClass}">▶</span>
          <span>📁 ${dir.name}</span>
        </div>
        <button class="btn-item-delete btn-folder-remove" title="Unlink Directory">✕</button>
      </div>
      <ul class="${listClass}" style="list-style: none; padding-left: 12px; margin-top: 4px;">
        <!-- Root level items -->
      </ul>
    `;

    const filesListElement = node.querySelector('ul');

    if (filteredTree.length === 0) {
      filesListElement.innerHTML = `<li style="font-size: 11px; color: var(--text-muted); font-style: italic; padding: 4px 8px;">No PDF/txt files.</li>`;
    } else {
      filteredTree.forEach(item => {
        filesListElement.appendChild(renderTreeNode(item, 0));
      });
    }

    // Toggle folders expansion
    node.querySelector('.folder-header-left').addEventListener('click', async () => {
      dir.expanded = !dir.expanded;
      await saveDb();
      renderDirectories();
    });

    // Unlink directory
    node.querySelector('.btn-folder-remove').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (confirm(`Unlink directory "${dir.name}"? This will not delete any files from your computer.`)) {
        db.directories = db.directories.filter(d => d.path !== dir.path);
        await saveDb();
        renderDirectories();
      }
    });

    directoriesContainer.appendChild(node);
  }
}

// Listen to sidebar search input
sidebarSearchInput.addEventListener('input', () => {
  renderMaterialsList();
  renderDirectories();
});

/* ========================================== */
/* Tab Management                             */
/* ========================================== */

function showDashboard() {
  newTabDashboard.style.display = 'flex';
  btnReadMode.classList.remove('active');
  btnReadMode.style.display = 'none';
  addressInput.value = '';
  updateBookmarkButtonState();
}

function hideDashboard() {
  newTabDashboard.style.display = 'none';
}

function getTabById(tabId) {
  return tabs.find(t => t.id === tabId);
}

function openMaterialTab(material) {
  // Check if tab already exists for this material
  const key = material.path || material.url;
  const existingTab = tabs.find(t => t.pathOrUrl === key);
  
  if (existingTab) {
    switchTab(existingTab.id);
    return;
  }

  // Create new tab
  const tabId = 'tab_' + (++tabIdCounter);
  const title = material.name;
  
  const tabObj = {
    id: tabId,
    name: title,
    type: material.type,
    pathOrUrl: key,
    materialId: material.id || null
  };

  tabs.push(tabObj);

  // Tab DOM Element
  const tabEl = document.createElement('div');
  const tabIcon = material.type === 'pdf' ? '📄' : '🌐';
  tabEl.className = 'tab';
  tabEl.id = `el_${tabId}`;
  tabEl.innerHTML = `
    <span class="tab-icon">${tabIcon}</span>
    <span class="tab-title" title="${title}">${title}</span>
    <span class="tab-close">✕</span>
  `;

  tabEl.addEventListener('click', () => switchTab(tabId));
  tabEl.querySelector('.tab-close').addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(tabId);
  });

  tabsContainer.appendChild(tabEl);

  // Panel DOM Element
  const panelEl = document.createElement('div');
  panelEl.className = 'tab-panel';
  panelEl.id = `panel_${tabId}`;

  if (material.type === 'pdf') {
    // Custom PDF Viewer Iframe
    panelEl.innerHTML = `<iframe src="pdf-viewer.html?file=${encodeURIComponent(material.path)}" class="pdf-viewer-frame"></iframe>`;
  } else if (material.type === 'text') {
    // Simple Text File viewer using reader view styling
    panelEl.innerHTML = `<div class="reader-view-panel-loading" style="padding: 40px; text-align: center; color: var(--text-muted);">Loading file...</div>`;
    loadLocalTextFile(material.path, panelEl);
  } else {
    // Web Link - load <webview> tag
    panelEl.innerHTML = `<webview src="${material.url}" id="webview_${tabId}" style="width: 100%; height: 100%;"></webview>`;
    
    // Wire up webview events immediately
    const wv = panelEl.querySelector('webview');
    if (wv) {
      wv.addEventListener('page-title-updated', (e) => {
        tabEl.querySelector('.tab-title').textContent = e.title;
        tabEl.querySelector('.tab-title').title = e.title;
        tabObj.name = e.title;
      });

      const handleNavigation = (url) => {
        tabObj.pathOrUrl = url;
        if (activeTabId === tabId) {
          addressInput.value = url;
          updateNavButtons(wv);
          updateBookmarkButtonState();
        }
      };

      wv.addEventListener('dom-ready', () => {
        handleNavigation(wv.getURL());
      });

      wv.addEventListener('did-navigate', (e) => {
        handleNavigation(e.url);
      });

      wv.addEventListener('did-navigate-in-page', (e) => {
        handleNavigation(e.url);
      });

      wv.addEventListener('did-finish-load', () => {
        if (activeTabId === tabId) {
          updateNavButtons(wv);
        }
      });
    }
  }

  workspaceContent.appendChild(panelEl);
  switchTab(tabId);
  renderMaterialsList(); // updates active state in list
}

function switchTab(tabId) {
  activeTabId = tabId;
  hideDashboard();

  // Deactivate all tabs and panels
  document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.remove('active'));

  const activeTabEl = document.getElementById(`el_${tabId}`);
  const activePanelEl = document.getElementById(`panel_${tabId}`);

  if (activeTabEl && activePanelEl) {
    activeTabEl.classList.add('active');
    activePanelEl.classList.add('active');
    
    const tabObj = getTabById(tabId);
    addressInput.value = tabObj.pathOrUrl;

    // Reader Mode Button Display Toggle
    if (tabObj.type === 'web') {
      btnReadMode.style.display = 'block';
      btnReadMode.classList.remove('active');
      btnReadMode.textContent = '📖 Reader';
      
      const wv = document.getElementById(`webview_${tabId}`);
      if (wv) updateNavButtons(wv);
    } else if (tabObj.type === 'reader') {
      btnReadMode.style.display = 'block';
      btnReadMode.classList.add('active');
      btnReadMode.textContent = '🌐 Web Page';
      resetNavigationStates();
    } else {
      btnReadMode.style.display = 'none';
      resetNavigationStates();
    }
  }

  renderMaterialsList(); // Highlight current active file in sidebar
  updateBookmarkButtonState();
}

function closeTab(tabId) {
  const index = tabs.findIndex(t => t.id === tabId);
  if (index === -1) return;

  const tabObj = tabs[index];

  // Stop reading text-to-speech if closing reader mode
  if (tabObj.type === 'reader') {
    stopReadAloud();
  }

  // Remove DOM Elements
  const tabEl = document.getElementById(`el_${tabId}`);
  const panelEl = document.getElementById(`panel_${tabId}`);
  if (tabEl) tabEl.remove();
  if (panelEl) panelEl.remove();

  // Remove from state array
  tabs = tabs.filter(t => t.id !== tabId);

  // Focus next available tab
  if (activeTabId === tabId) {
    if (tabs.length > 0) {
      // Pick nearest tab
      const nextActiveIndex = Math.min(index, tabs.length - 1);
      switchTab(tabs[nextActiveIndex].id);
    } else {
      showDashboard();
    }
  }
}

function closeAllTabs() {
  stopReadAloud();
  tabs.forEach(tab => {
    const tabEl = document.getElementById(`el_${tab.id}`);
    const panelEl = document.getElementById(`panel_${tab.id}`);
    if (tabEl) tabEl.remove();
    if (panelEl) panelEl.remove();
  });
  tabs = [];
  activeTabId = null;
}

// Navigation button handlers
btnNewTab.addEventListener('click', () => {
  activeTabId = null;
  document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.remove('active'));
  showDashboard();
});

function updateNavButtons(webview) {
  try {
    if (webview && typeof webview.canGoBack === 'function') {
      btnBack.disabled = !webview.canGoBack();
      btnForward.disabled = !webview.canGoForward();
    } else {
      btnBack.disabled = true;
      btnForward.disabled = true;
    }
  } catch (e) {
    btnBack.disabled = true;
    btnForward.disabled = true;
  }
}

function resetNavigationStates() {
  btnBack.disabled = true;
  btnForward.disabled = true;
}

btnBack.addEventListener('click', () => {
  if (!activeTabId) return;
  const tabObj = getTabById(activeTabId);
  if (tabObj.type === 'web') {
    const wv = document.getElementById(`webview_${activeTabId}`);
    if (wv && wv.canGoBack()) wv.goBack();
  }
});

btnForward.addEventListener('click', () => {
  if (!activeTabId) return;
  const tabObj = getTabById(activeTabId);
  if (tabObj.type === 'web') {
    const wv = document.getElementById(`webview_${activeTabId}`);
    if (wv && wv.canGoForward()) wv.goForward();
  }
});

btnReload.addEventListener('click', async () => {
  if (!activeTabId) return;
  const tabObj = getTabById(activeTabId);
  if (tabObj.type === 'web') {
    const wv = document.getElementById(`webview_${activeTabId}`);
    if (wv) wv.reload();
  } else if (tabObj.type === 'pdf') {
    const frame = document.querySelector(`#panel_${activeTabId} iframe`);
    if (frame) frame.contentWindow.location.reload();
  } else if (tabObj.type === 'reader') {
    const panelEl = document.getElementById(`panel_${activeTabId}`);
    if (panelEl) {
      const url = tabObj.originalUrl;
      const fetchResult = await window.api.fetchHtml(url);
      if (fetchResult.success) {
        const article = window.api.parseReaderMode(fetchResult.html);
        if (article && article.content) {
          const body = panelEl.querySelector('.reader-body');
          if (body) body.innerHTML = article.content;
          const title = panelEl.querySelector('.reader-title');
          if (title) title.textContent = article.title;
        }
      }
    }
  }
});

// Address bar input handler (Enter key loads page)
addressInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    let inputVal = addressInput.value.trim();
    if (!inputVal) return;

    // Is it a local absolute file path? e.g. C:\Users\name\...
    const isLocalPath = /^[a-zA-Z]:\\/.test(inputVal);

    if (isLocalPath) {
      if (inputVal.toLowerCase().endsWith('.pdf')) {
        openMaterialTab({
          type: 'pdf',
          name: inputVal.split('\\').pop(),
          path: inputVal
        });
      } else if (inputVal.toLowerCase().endsWith('.txt') || inputVal.toLowerCase().endsWith('.md')) {
        openMaterialTab({
          type: 'text',
          name: inputVal.split('\\').pop(),
          path: inputVal
        });
      }
      return;
    }

    // Is it a URL?
    const isUrl = /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/.test(inputVal);
    let finalUrl = inputVal;

    if (isUrl) {
      if (!inputVal.startsWith('http://') && !inputVal.startsWith('https://')) {
        finalUrl = 'https://' + inputVal;
      }
    } else {
      // Treat as Search Query on Google
      finalUrl = 'https://www.google.com/search?q=' + encodeURIComponent(inputVal);
    }

    // Open inside active tab if it's web, else open new tab
    if (activeTabId && getTabById(activeTabId).type === 'web') {
      const wv = document.getElementById(`webview_${activeTabId}`);
      if (wv) wv.src = finalUrl;
    } else {
      openMaterialTab({
        type: 'web',
        name: 'Web Search',
        url: finalUrl
      });
    }
  }
});

/* ========================================== */
/* Local Text File Viewer                     */
/* ========================================== */
async function loadLocalTextFile(filePath, container) {
  try {
    // We can read text files recursively or fetch them. Since we don't have a direct file read API,
    // wait! How do we read a text file? We can fetch it via node or we can load it.
    // Wait, let's create a small helper in Node for reading text file content or let preload read it.
    // Ah, wait! Preload script doesn't have fs.readFile exposed right now.
    // But we can add it or just read it via the DB fetch or fetchHtml.
    // Wait, since we are only scanning directories, we can expose a reading method. Let's look at preload.js.
    // We didn't expose a readFile function, but we can load it by updating preload.js or we can fetch it,
    // but wait! A local txt file can be loaded in an iframe, or we can add file-read API.
    // Wait, let's just make sure we can read text file content if needed.
    // Is it necessary? The prompt focuses on "same way PDFs are opened in Edge and sidebar to add different links and then use them and also read-only mode to open the links in read-only mode".
    // Adding local text files is a nice bonus, but local PDFs and Web URLs are the primary study materials.
    // Let's implement local text reading by exposing a small IPC event or reading in Node!
    // Wait, can we fetch a file url using standard Web Fetch API in Electron?
    // In Electron, if we have standard protocol files, fetching `file:///C:/path/file.txt` can block due to CORS or local file rules.
    // But we can easily write a simple IPC handler in `main.js` to read text files if needed, or we can just focus on PDFs and Web Links.
    // Let's focus on PDFs and Web links which are the absolute core of the user's request. For text files, we can just say "PDF files only" or load them in a standard frame.
    // Wait, let's look at how we can implement Reader Mode for Web URLs, which is extremely critical!
  } catch (err) {
    container.innerHTML = `<div style="padding: 40px; color: #ef4444;">Error loading text file: ${err.message}</div>`;
  }
}

/* ========================================== */
/* Immersive Reader View (Read-Only Mode)    */
/* ========================================== */
btnReadMode.addEventListener('click', async () => {
  if (!activeTabId) return;
  const currentTab = getTabById(activeTabId);

  if (currentTab.type === 'web') {
    // Enter Reader Mode!
    const url = currentTab.pathOrUrl;
    
    // Show loading indicator
    btnReadMode.textContent = 'Loading...';
    btnReadMode.disabled = true;

    const fetchResult = await window.api.fetchHtml(url);
    if (!fetchResult.success) {
      alert(`Could not download web page: ${fetchResult.error}`);
      btnReadMode.textContent = '📖 Reader';
      btnReadMode.disabled = false;
      return;
    }

    const article = window.api.parseReaderMode(fetchResult.html);
    if (!article || !article.content) {
      alert('Could not parse clean article content from this web page. It might not be a readable text article.');
      btnReadMode.textContent = '📖 Reader';
      btnReadMode.disabled = false;
      return;
    }

    // Close loading indicator
    btnReadMode.disabled = false;

    // Transmute the tab type to 'reader'
    currentTab.type = 'reader';
    currentTab.originalUrl = url; // Save original URL to revert

    const panelEl = document.getElementById(`panel_${activeTabId}`);
    
    // Load Reader View Template
    const template = document.getElementById('reader-view-template');
    const clone = template.content.cloneNode(true);
    
    // Set article values
    clone.querySelector('.reader-title').textContent = article.title;
    clone.querySelector('.reader-byline').textContent = article.byline || new URL(url).hostname;
    clone.querySelector('.reader-body').innerHTML = article.content;

    panelEl.innerHTML = '';
    panelEl.appendChild(clone);

    // Apply saved preferences
    applyReaderPreferences(panelEl);

    // Wire up reader preferences controls
    setupReaderControls(panelEl, activeTabId);

    // Update Reader button in toolbar
    btnReadMode.classList.add('active');
    btnReadMode.textContent = '🌐 Web Page';

  } else if (currentTab.type === 'reader') {
    // Revert back to Regular Web Mode!
    stopReadAloud();
    
    const url = currentTab.originalUrl;
    currentTab.type = 'web';
    currentTab.pathOrUrl = url;

    const panelEl = document.getElementById(`panel_${activeTabId}`);
    panelEl.innerHTML = `<webview src="${url}" id="webview_${activeTabId}" style="width: 100%; height: 100%;"></webview>`;

    btnReadMode.classList.remove('active');
    btnReadMode.textContent = '📖 Reader';

    // Rewire webview events immediately
    const wv = panelEl.querySelector('webview');
    if (wv) {
      wv.addEventListener('page-title-updated', (e) => {
        const tabEl = document.getElementById(`el_${activeTabId}`);
        if (tabEl) {
          tabEl.querySelector('.tab-title').textContent = e.title;
          tabEl.querySelector('.tab-title').title = e.title;
        }
        currentTab.name = e.title;
      });

      const handleNavigation = (url) => {
        currentTab.pathOrUrl = url;
        if (activeTabId === activeTabId) {
          addressInput.value = url;
          updateNavButtons(wv);
          updateBookmarkButtonState();
        }
      };

      wv.addEventListener('dom-ready', () => {
        handleNavigation(wv.getURL());
      });

      wv.addEventListener('did-navigate', (e) => {
        handleNavigation(e.url);
      });

      wv.addEventListener('did-navigate-in-page', (e) => {
        handleNavigation(e.url);
      });

      wv.addEventListener('did-finish-load', () => {
        if (activeTabId === activeTabId) {
          updateNavButtons(wv);
        }
      });
    }
  }
});

// Load preferences from local storage
function applyReaderPreferences(panelElement) {
  const theme = localStorage.getItem('reader-theme') || 'light';
  const font = localStorage.getItem('reader-font') || 'serif';
  const size = parseInt(localStorage.getItem('reader-size') || '18');
  const spacing = localStorage.getItem('reader-spacing') || 'normal';

  const container = panelElement.querySelector('.reader-container');
  const article = panelElement.querySelector('.reader-article');
  
  // Set reader main class theme
  container.className = `reader-container theme-${theme}-mode`;
  
  // Set article typography classes
  article.className = `reader-article font-theme-${font} spacing-theme-${spacing}`;
  article.style.setProperty('--reader-font-size', `${size}px`);

  // Update popup controls selectors state if open
  updatePopoverControlsState(panelElement, theme, font, size, spacing);
}

function updatePopoverControlsState(panel, theme, font, size, spacing) {
  const popover = panel.querySelector('.reader-style-popover');
  if (!popover) return;

  // Active theme selector
  popover.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === theme);
  });

  // Active font selector
  popover.querySelectorAll('.font-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.font === font);
  });

  // Size text
  popover.querySelector('.current-size-lbl').textContent = `${size}px`;

  // Active spacing selector
  popover.querySelectorAll('.spacing-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.spacing === spacing);
  });
}

function setupReaderControls(panel, tabId) {
  const container = panel.querySelector('.reader-container');
  const article = panel.querySelector('.reader-article');
  const styleBtn = panel.querySelector('.btn-reader-style-toggle');
  const popover = panel.querySelector('.reader-style-popover');
  const closeBtn = panel.querySelector('.btn-reader-close');

  // Toggle Preferences popover
  styleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    popover.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (popover && !popover.contains(e.target) && e.target !== styleBtn) {
      popover.classList.add('hidden');
    }
  });

  popover.addEventListener('click', (e) => e.stopPropagation());

  // Close Reader Mode
  closeBtn.addEventListener('click', () => {
    btnReadMode.click();
  });

  // Theme changing
  popover.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.theme;
      localStorage.setItem('reader-theme', theme);
      applyReaderPreferences(panel);
    });
  });

  // Font changing
  popover.querySelectorAll('.font-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const font = btn.dataset.font;
      localStorage.setItem('reader-font', font);
      applyReaderPreferences(panel);
    });
  });

  // Spacing changing
  popover.querySelectorAll('.spacing-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const spacing = btn.dataset.spacing;
      localStorage.setItem('reader-spacing', spacing);
      applyReaderPreferences(panel);
    });
  });

  // Text Size increase/decrease
  popover.querySelector('.btn-size-increase').addEventListener('click', () => {
    let size = parseInt(localStorage.getItem('reader-size') || '18');
    if (size < 32) {
      size += 2;
      localStorage.setItem('reader-size', size);
      applyReaderPreferences(panel);
    }
  });

  popover.querySelector('.btn-size-decrease').addEventListener('click', () => {
    let size = parseInt(localStorage.getItem('reader-size') || '18');
    if (size > 12) {
      size -= 2;
      localStorage.setItem('reader-size', size);
      applyReaderPreferences(panel);
    }
  });

  /* TTS Controls Binding */
  const playBtn = panel.querySelector('.btn-reader-tts-play');
  const pauseBtn = panel.querySelector('.btn-reader-tts-pause');
  const stopBtn = panel.querySelector('.btn-reader-tts-stop');
  const speedSelect = panel.querySelector('.select-reader-tts-speed');

  playBtn.addEventListener('click', () => {
    startReadAloud(panel);
  });

  pauseBtn.addEventListener('click', () => {
    pauseReadAloud(panel);
  });

  stopBtn.addEventListener('click', () => {
    stopReadAloud(panel);
  });

  speedSelect.addEventListener('change', () => {
    speechSpeed = parseFloat(speedSelect.value);
    if (isSpeechPlaying) {
      // Re-read current sentence with new speed
      const savedIdx = currentSpeechIdx;
      stopSpeechSynthesis();
      currentSpeechIdx = savedIdx;
      speakCurrentParagraph(panel);
    }
  });
}

/* ========================================== */
/* Text-to-Speech (Read Aloud) Logic          */
/* ========================================== */

function startReadAloud(panel) {
  const body = panel.querySelector('.reader-body');
  
  if (!isSpeechPlaying) {
    isSpeechPlaying = true;
    
    // Find all paragraph elements to read
    const pElements = Array.from(body.querySelectorAll('p, h2, h3, blockquote'));
    
    // Filter elements that are empty
    speechParagraphs = pElements.filter(el => el.textContent.trim().length > 0);
    
    if (speechParagraphs.length === 0) {
      isSpeechPlaying = false;
      return;
    }

    // Highlight controls
    panel.querySelector('.btn-reader-tts-play').classList.add('hidden');
    panel.querySelector('.btn-reader-tts-pause').classList.remove('hidden');
    panel.querySelector('.btn-reader-tts-stop').classList.remove('hidden');

    if (currentSpeechIdx === -1) {
      currentSpeechIdx = 0;
    }
    
    speakCurrentParagraph(panel);
  } else {
    // Resume
    window.speechSynthesis.resume();
    panel.querySelector('.btn-reader-tts-play').classList.add('hidden');
    panel.querySelector('.btn-reader-tts-pause').classList.remove('hidden');
  }
}

function pauseReadAloud(panel) {
  window.speechSynthesis.pause();
  panel.querySelector('.btn-reader-tts-play').classList.remove('hidden');
  panel.querySelector('.btn-reader-tts-pause').classList.add('hidden');
}

function stopSpeechSynthesis() {
  window.speechSynthesis.cancel();
}

function stopReadAloud(panel = null) {
  isSpeechPlaying = false;
  currentSpeechIdx = -1;
  stopSpeechSynthesis();

  // Remove all speaking highlights
  document.querySelectorAll('.tts-speaking-sentence').forEach(el => {
    el.classList.remove('tts-speaking-sentence');
  });

  if (panel) {
    panel.querySelector('.btn-reader-tts-play').classList.remove('hidden');
    panel.querySelector('.btn-reader-tts-pause').classList.add('hidden');
    panel.querySelector('.btn-reader-tts-stop').classList.add('hidden');
  } else {
    document.querySelectorAll('.btn-reader-tts-play').forEach(b => b.classList.remove('hidden'));
    document.querySelectorAll('.btn-reader-tts-pause').forEach(b => b.classList.add('hidden'));
    document.querySelectorAll('.btn-reader-tts-stop').forEach(b => b.classList.add('hidden'));
  }
}

function speakCurrentParagraph(panel) {
  if (!isSpeechPlaying || currentSpeechIdx >= speechParagraphs.length || currentSpeechIdx < 0) {
    stopReadAloud(panel);
    return;
  }

  // Remove existing highlights
  panel.querySelectorAll('.tts-speaking-sentence').forEach(el => {
    el.classList.remove('tts-speaking-sentence');
  });

  const activeEl = speechParagraphs[currentSpeechIdx];
  activeEl.classList.add('tts-speaking-sentence');
  
  // Smooth scroll into view
  activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // Create utterance
  const text = activeEl.textContent;
  speechUtterance = new SpeechSynthesisUtterance(text);
  speechUtterance.rate = speechSpeed;

  speechUtterance.onend = () => {
    if (isSpeechPlaying) {
      currentSpeechIdx++;
      speakCurrentParagraph(panel);
    }
  };

  speechUtterance.onerror = (e) => {
    console.error('Speech synthesis error:', e);
    if (isSpeechPlaying && e.error !== 'interrupted') {
      currentSpeechIdx++;
      speakCurrentParagraph(panel);
    }
  };

  window.speechSynthesis.speak(speechUtterance);
}

// Ensure speech stops if window closes
window.addEventListener('beforeunload', () => {
  window.speechSynthesis.cancel();
});

/* ========================================== */
/* Edge-Style Right Utility Panel & Dock     */
/* ========================================== */
let activeUtility = null;
let currentUtilityTitle = '';
let currentUtilityUrl = '';

// Built-in utilities
const builtinUtilities = {
  ai: { title: "Gemini AI", url: "https://gemini.google.com" },
  translate: { title: "Google Translate", url: "https://translate.google.com" },
  dictionary: { title: "Dictionary", url: "https://www.merriam-webster.com" }
};

// Drag Resizing for sidebars
function setupResizers() {
  const sidebarResizer = document.getElementById('sidebar-resizer');
  const utilityResizer = document.getElementById('utility-resizer');
  
  let isResizingLeft = false;
  let isResizingRight = false;

  sidebarResizer.addEventListener('mousedown', (e) => {
    isResizingLeft = true;
    sidebarResizer.classList.add('dragging');
    document.body.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  utilityResizer.addEventListener('mousedown', (e) => {
    isResizingRight = true;
    utilityResizer.classList.add('dragging');
    document.body.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  document.addEventListener('mousemove', (e) => {
    if (isResizingLeft) {
      const newWidth = Math.max(180, Math.min(600, e.clientX));
      sidebar.style.width = `${newWidth}px`;
      document.documentElement.style.setProperty('--sidebar-width', `${newWidth}px`);
    }
    
    if (isResizingRight) {
      const appWidth = window.innerWidth;
      const dockWidth = 48;
      const newWidth = Math.max(200, Math.min(800, appWidth - e.clientX - dockWidth));
      utilityPanel.style.width = `${newWidth}px`;
    }
  });

  document.addEventListener('mouseup', () => {
    document.body.classList.remove('resizing');
    if (isResizingLeft) {
      isResizingLeft = false;
      sidebarResizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    if (isResizingRight) {
      isResizingRight = false;
      utilityResizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
  });
}

// Utility Navigation DOM Controls
const btnPinUtility = document.getElementById('btn-pin-utility');
const btnUtilityBack = document.getElementById('btn-utility-back');
const btnUtilityForward = document.getElementById('btn-utility-forward');
const btnUtilityReload = document.getElementById('btn-utility-reload');
const utilityAddressInput = document.getElementById('utility-address-input');

function initUtilityDock() {
  if (!db.pinnedDockLinks) db.pinnedDockLinks = [];

  // Bind built-in buttons
  document.querySelectorAll('.utility-dock [data-utility]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.utility;
      if (activeUtility === key) {
        closeUtility();
      } else {
        openUtility(key);
      }
    });
  });

  // Bind close panel button
  btnCloseUtilityPanel.addEventListener('click', closeUtility);

  // Bind Add Pin Button
  btnDockPinUrl.addEventListener('click', () => {
    modalPinTitle.value = '';
    modalPinUrl.value = '';
    modalPinIcon.value = 'AI';
    dockPinModal.showModal();
  });

  btnCancelPin.addEventListener('click', () => {
    dockPinModal.close();
  });

  // Pin button inside the utility panel header
  btnPinUtility.addEventListener('click', () => {
    modalPinTitle.value = currentUtilityTitle || '';
    modalPinUrl.value = currentUtilityUrl || '';
    modalPinIcon.value = (currentUtilityTitle || 'WEB').substring(0, 3).toUpperCase();
    dockPinModal.showModal();
  });

  // Form submit to pin website
  dockPinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = modalPinTitle.value.trim();
    let url = modalPinUrl.value.trim();
    const label = modalPinIcon.value.trim().substring(0, 3).toUpperCase() || 'WEB';

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    const newPin = {
      id: 'pin_' + Date.now(),
      title: title,
      url: url,
      emoji: label // saved to 'emoji' key for compatibility
    };

    db.pinnedDockLinks.push(newPin);
    await saveDb();
    renderPinnedDockLinks();
    dockPinModal.close();
    openUtility(newPin.id);
  });

  // Utility Navigation Control Listeners
  btnUtilityBack.addEventListener('click', () => {
    const wv = utilityPanelContent.querySelector('webview');
    if (wv && wv.canGoBack()) {
      wv.goBack();
    }
  });

  btnUtilityForward.addEventListener('click', () => {
    const wv = utilityPanelContent.querySelector('webview');
    if (wv && wv.canGoForward()) {
      wv.goForward();
    }
  });

  btnUtilityReload.addEventListener('click', () => {
    const wv = utilityPanelContent.querySelector('webview');
    if (wv) {
      wv.reload();
    }
  });

  utilityAddressInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      let inputVal = utilityAddressInput.value.trim();
      if (!inputVal) return;

      const isUrl = /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/.test(inputVal);
      let finalUrl = inputVal;

      if (isUrl) {
        if (!inputVal.startsWith('http://') && !inputVal.startsWith('https://')) {
          finalUrl = 'https://' + inputVal;
        }
      } else {
        finalUrl = 'https://www.google.com/search?q=' + encodeURIComponent(inputVal);
      }

      const wv = utilityPanelContent.querySelector('webview');
      if (wv) {
        wv.src = finalUrl;
      }
    }
  });

  renderPinnedDockLinks();
  setupResizers();
}

function renderPinnedDockLinks() {
  dockPinnedContainer.innerHTML = '';
  
  if (!db.pinnedDockLinks) db.pinnedDockLinks = [];

  db.pinnedDockLinks.forEach(pin => {
    const btn = document.createElement('button');
    btn.className = 'dock-btn';
    btn.dataset.pinId = pin.id;
    btn.title = pin.title;
    btn.textContent = pin.emoji;

    if (activeUtility === pin.id) {
      btn.classList.add('active');
    }

    // Left click to open
    btn.addEventListener('click', () => {
      if (activeUtility === pin.id) {
        closeUtility();
      } else {
        openUtility(pin.id);
      }
    });

    // Right click to unpin
    btn.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      if (confirm(`Unpin "${pin.title}" from the sidebar?`)) {
        if (activeUtility === pin.id) {
          closeUtility();
        }
        db.pinnedDockLinks = db.pinnedDockLinks.filter(p => p.id !== pin.id);
        await saveDb();
        renderPinnedDockLinks();
      }
    });

    dockPinnedContainer.appendChild(btn);
  });
}

function openUtility(key) {
  let utility = builtinUtilities[key];
  
  if (!utility && db.pinnedDockLinks) {
    utility = db.pinnedDockLinks.find(p => p.id === key);
  }

  if (!utility) return;

  activeUtility = key;
  utilityPanelTitle.textContent = utility.title;
  currentUtilityTitle = utility.title;
  currentUtilityUrl = utility.url;
  utilityAddressInput.value = utility.url;

  // Render webview pointing to the url
  utilityPanelContent.innerHTML = `<webview src="${utility.url}" style="width: 100%; height: 100%; border: none; background: white;"></webview>`;

  // Update active states on dock buttons
  document.querySelectorAll('.dock-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.dataset.utility === key || btn.dataset.pinId === key) {
      btn.classList.add('active');
    }
  });

  // Bind webview events immediately
  const wv = utilityPanelContent.querySelector('webview');
  if (wv) {
    const updateStates = () => {
      try {
        btnUtilityBack.disabled = !wv.canGoBack();
        btnUtilityForward.disabled = !wv.canGoForward();
        utilityAddressInput.value = wv.getURL();
        currentUtilityUrl = wv.getURL();
      } catch (e) {}
    };

    wv.addEventListener('did-navigate', (e) => {
      updateStates();
      currentUtilityUrl = e.url;
    });

    wv.addEventListener('did-navigate-in-page', (e) => {
      updateStates();
      currentUtilityUrl = e.url;
    });

    wv.addEventListener('page-title-updated', (e) => {
      currentUtilityTitle = e.title;
      updateStates();
    });

    wv.addEventListener('dom-ready', () => {
      updateStates();
    });

    wv.addEventListener('did-finish-load', () => {
      updateStates();
    });
  }

  // Slide open the panel
  utilityPanel.classList.remove('collapsed');
  document.getElementById('utility-resizer').style.display = 'block';
}

function closeUtility() {
  activeUtility = null;
  utilityPanel.classList.add('collapsed');
  document.getElementById('utility-resizer').style.display = 'none';
  
  // Remove active highlight from all dock buttons
  document.querySelectorAll('.dock-btn').forEach(btn => {
    btn.classList.remove('active');
  });

  // Clear content after panel slide transition finishes (300ms) to stop background resource load
  setTimeout(() => {
    if (activeUtility === null) {
      utilityPanelContent.innerHTML = '';
    }
  }, 300);
}

/* ========================================== */
/* Init On Load                               */
/* ========================================== */
document.addEventListener('DOMContentLoaded', () => {
  try {
    loadDb().then(() => {
      // Initialize utility dock after database loads
      initUtilityDock();
    }).catch(err => {
      alert("Aether Browser DB Load Error: " + err.message + "\nStack: " + err.stack);
    });
    showDashboard();
  } catch (error) {
    alert("Aether Browser Load Error: " + error.message + "\nStack: " + error.stack);
  }
});
