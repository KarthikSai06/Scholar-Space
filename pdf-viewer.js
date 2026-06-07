import * as pdfjsLib from './node_modules/pdfjs-dist/build/pdf.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = './node_modules/pdfjs-dist/build/pdf.worker.mjs';

const api = window.api || (window.parent && window.parent.api);

// Application state
let pdfDoc = null;
let pdfScale = 1.25;
let pdfRotation = 0;
let pdfPath = '';
let totalPages = 0;
let db = { directories: [], materials: [], annotations: {} };

let activeRenderTasks = {};
let renderScale = 1.25;
let zoomTimeout = null;

// Drawing state
let activeTool = 'select'; // select, pen, highlighter, note, eraser
let isDrawing = false;
let currentPath = null;
let currentPathPoints = [];
let penColor = '#000000';
let penWidth = 3;
let highlighterColor = 'rgba(253, 224, 71, 0.45)';
let highlighterWidth = 20;

// Read Aloud State
let isReadingAloud = false;
let currentReadPage = 1;
let readUtterance = null;

// DOM Elements
const pdfPagesWrapper = document.getElementById('pdf-pages-wrapper');
const pdfScrollArea = document.getElementById('pdf-scroll-area');
const inputPageNum = document.getElementById('input-page-num');
const labelTotalPages = document.getElementById('label-total-pages');
const labelZoom = document.getElementById('label-zoom');
const loadingOverlay = document.getElementById('pdf-loading-overlay');
const tocListContainer = document.getElementById('toc-list-container');
const tocPane = document.getElementById('pdf-toc-pane');

// Toolbar buttons
const btnToc = document.getElementById('btn-toc');
const btnPrevPage = document.getElementById('btn-prev-page');
const btnNextPage = document.getElementById('btn-next-page');
const btnZoomIn = document.getElementById('btn-zoom-in');
const btnZoomOut = document.getElementById('btn-zoom-out');
const btnFitWidth = document.getElementById('btn-fit-width');
const btnFitPage = document.getElementById('btn-fit-page');
const btnRotate = document.getElementById('btn-rotate');

const btnSelect = document.getElementById('btn-select');
const btnPen = document.getElementById('btn-pen');
const btnHighlighter = document.getElementById('btn-highlighter');
const btnAddNote = document.getElementById('btn-add-note');
const btnEraser = document.getElementById('btn-eraser');
const btnPdfTts = document.getElementById('btn-pdf-tts');
const btnPdfSave = document.getElementById('btn-pdf-save');

const penPopover = document.getElementById('pen-popover');
const highlighterPopover = document.getElementById('highlighter-popover');

/* ========================================== */
/* Initialization & Loading                   */
/* ========================================== */
async function init() {
  // Parse URL query parameter
  const urlParams = new URLSearchParams(window.location.search);
  pdfPath = urlParams.get('file');

  if (!pdfPath) {
    showLoadingStatus('Error: No PDF path provided.', true);
    return;
  }

  // Load Database
  if (api) {
    db = await api.dbGet();
  }

  // Load PDF
  try {
    showLoadingStatus('Opening PDF document...');
    const loadingTask = pdfjsLib.getDocument({
      url: pdfPath,
      enableXfa: true
    });
    
    pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages;
    labelTotalPages.textContent = `/ ${totalPages}`;
    inputPageNum.max = totalPages;

    showLoadingStatus('Reading outline...');
    loadOutline();

    showLoadingStatus('Rendering document...');
    await renderAllPages();

    hideLoadingOverlay();
    updatePageCounterOnScroll();

  } catch (error) {
    console.error('Failed to load PDF:', error);
    showLoadingStatus(`Error: Failed to open PDF document. (${error.message})`, true);
  }
}

function showLoadingStatus(msg, isError = false) {
  loadingOverlay.style.display = 'flex';
  const statusEl = document.getElementById('loading-status');
  statusEl.textContent = msg;
  if (isError) {
    statusEl.style.color = '#ef4444';
    const spinner = loadingOverlay.querySelector('.spinner');
    if (spinner) spinner.style.display = 'none';
  }
}

function hideLoadingOverlay() {
  loadingOverlay.style.display = 'none';
}

/* ========================================== */
/* PDF Page Rendering                         */
/* ========================================== */
async function renderAllPages() {
  pdfPagesWrapper.innerHTML = '';
  
  for (let i = 1; i <= totalPages; i++) {
    const pageContainer = document.createElement('div');
    pageContainer.className = 'pdf-page-container';
    pageContainer.id = `page-container-${i}`;
    pageContainer.dataset.pageNum = i;

    // Renders canvas
    const canvas = document.createElement('canvas');
    canvas.className = 'pdf-page-canvas';
    pageContainer.appendChild(canvas);

    // SVG Annotation overlay
    const svgOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgOverlay.setAttribute('class', 'drawing-overlay-canvas');
    svgOverlay.dataset.pageNum = i;
    pageContainer.appendChild(svgOverlay);

    // Text selection overlay
    const textLayer = document.createElement('div');
    textLayer.className = 'text-layer-overlay';
    pageContainer.appendChild(textLayer);

    pdfPagesWrapper.appendChild(pageContainer);

    // Render page contents
    await renderPage(i, pageContainer, canvas, svgOverlay, textLayer);
  }
  
  // Restore drawings/notes
  restoreAllAnnotations();
}

async function renderPage(pageNum, container, canvas, svgOverlay, textLayer) {
  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: pdfScale, rotation: pdfRotation });

  // Size page container and canvas
  container.style.width = `${viewport.width}px`;
  container.style.height = `${viewport.height}px`;

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  // Set SVG viewBox to original dimensions so drawings scale naturally with zoom
  const origViewport = page.getViewport({ scale: 1.0, rotation: pdfRotation });
  container.dataset.origWidth = origViewport.width;
  container.dataset.origHeight = origViewport.height;
  
  svgOverlay.setAttribute('width', viewport.width);
  svgOverlay.setAttribute('height', viewport.height);
  svgOverlay.setAttribute('viewBox', `0 0 ${origViewport.width} ${origViewport.height}`);

  if (activeRenderTasks[pageNum]) {
    try {
      activeRenderTasks[pageNum].cancel();
    } catch (e) {}
  }

  const renderContext = {
    canvasContext: canvas.getContext('2d'),
    viewport: viewport
  };

  const renderTask = page.render(renderContext);
  activeRenderTasks[pageNum] = renderTask;

  try {
    await renderTask.promise;
    activeRenderTasks[pageNum] = null;
  } catch (err) {
    if (err.name === 'RenderingCancelledException' || err.message === 'Rendering cancelled, page destroyed') {
      return; // Ignore cancelled tasks
    }
    console.error('Render page error:', err);
  }

  // Render text layer to enable text selection
  textLayer.innerHTML = '';
  try {
    const textContent = await page.getTextContent();
    textLayer.style.width = `${viewport.width}px`;
    textLayer.style.height = `${viewport.height}px`;
    
    // Using PDF.js built-in text layer builder parameters manually
    textContent.items.forEach(item => {
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const style = textContent.styles[item.fontName];
      
      const fontHeight = Math.sqrt(tx[2] * tx[2] + tx[3] * tx[3]);
      
      const span = document.createElement('span');
      span.textContent = item.str;
      span.style.fontFamily = style ? style.fontFamily : 'sans-serif';
      span.style.fontSize = `${fontHeight}px`;
      span.style.left = `${tx[4]}px`;
      span.style.top = `${tx[5] - fontHeight}px`;
      span.style.transformOrigin = 'left bottom';
      
      textLayer.appendChild(span);

      const targetWidth = item.width * viewport.scale;
      const actualWidth = span.offsetWidth;
      if (actualWidth > 0 && targetWidth > 0) {
        span.style.transform = `scaleX(${targetWidth / actualWidth})`;
      }
    });
  } catch (err) {
    console.warn('Text layer render failed for page:', pageNum, err);
  }

  // Setup drawing events
  setupDrawingEventsForPage(svgOverlay, container, pageNum, origViewport);
}

// Quick rendering when changing scale or rotation
async function reRenderAllPages() {
  for (let i = 1; i <= totalPages; i++) {
    const container = document.getElementById(`page-container-${i}`);
    if (container) {
      const canvas = container.querySelector('.pdf-page-canvas');
      const svgOverlay = container.querySelector('.drawing-overlay-canvas');
      const textLayer = container.querySelector('.text-layer-overlay');
      const page = await pdfDoc.getPage(i);
      const viewport = page.getViewport({ scale: pdfScale, rotation: pdfRotation });
      const origViewport = page.getViewport({ scale: 1.0, rotation: pdfRotation });

      container.style.width = `${viewport.width}px`;
      container.style.height = `${viewport.height}px`;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      
      // Reset CSS width/height overrides on canvas to use buffer size directly
      canvas.style.width = '';
      canvas.style.height = '';

      container.dataset.origWidth = origViewport.width;
      container.dataset.origHeight = origViewport.height;

      svgOverlay.setAttribute('width', viewport.width);
      svgOverlay.setAttribute('height', viewport.height);
      svgOverlay.setAttribute('viewBox', `0 0 ${origViewport.width} ${origViewport.height}`);

      if (activeRenderTasks[i]) {
        try {
          activeRenderTasks[i].cancel();
        } catch (e) {}
      }

      const renderContext = {
        canvasContext: canvas.getContext('2d'),
        viewport: viewport
      };

      const renderTask = page.render(renderContext);
      activeRenderTasks[i] = renderTask;

      try {
        await renderTask.promise;
        activeRenderTasks[i] = null;
      } catch (err) {
        if (err.name === 'RenderingCancelledException' || err.message === 'Rendering cancelled, page destroyed') {
          continue; // Ignore
        }
        console.error('Re-render page error:', err);
      }

      // Text layer re-render
      textLayer.innerHTML = '';
      try {
        const textContent = await page.getTextContent();
        textLayer.style.width = `${viewport.width}px`;
        textLayer.style.height = `${viewport.height}px`;
        textLayer.style.transform = 'scale(1)'; // Reset visual scale transform
        // Using PDF.js built-in text layer builder parameters manually
        textContent.items.forEach(item => {
          const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
          const style = textContent.styles[item.fontName];
          
          const fontHeight = Math.sqrt(tx[2] * tx[2] + tx[3] * tx[3]);
          
          const span = document.createElement('span');
          span.textContent = item.str;
          span.style.fontFamily = style ? style.fontFamily : 'sans-serif';
          span.style.fontSize = `${fontHeight}px`;
          span.style.left = `${tx[4]}px`;
          span.style.top = `${tx[5] - fontHeight}px`;
          span.style.transformOrigin = 'left bottom';
          
          textLayer.appendChild(span);

          const targetWidth = item.width * viewport.scale;
          const actualWidth = span.offsetWidth;
          if (actualWidth > 0 && targetWidth > 0) {
            span.style.transform = `scaleX(${targetWidth / actualWidth})`;
          }
        });
      } catch (e) {}

      // Re-render drawings
      redrawPageAnnotations(i, svgOverlay);
    }
  }
}

/* ========================================== */
/* PDF Table of Contents                      */
/* ========================================== */
async function loadOutline() {
  tocListContainer.innerHTML = '';
  try {
    const outline = await pdfDoc.getOutline();
    if (!outline || outline.length === 0) {
      tocListContainer.innerHTML = `<div style="padding: 12px; color: var(--text-muted); font-style: italic; font-size: 11px;">No outline available in PDF.</div>`;
      return;
    }

    const list = document.createElement('ul');
    list.style.listStyle = 'none';
    
    for (const item of outline) {
      const li = document.createElement('li');
      li.className = 'toc-item';
      li.textContent = item.title;
      
      li.addEventListener('click', async () => {
        // Find page destination
        if (item.dest) {
          const destPageRef = item.dest[0];
          let pageIndex = -1;
          if (typeof destPageRef === 'object' && destPageRef !== null) {
            pageIndex = await pdfDoc.getPageIndex(destPageRef);
          } else if (typeof destPageRef === 'number') {
            pageIndex = destPageRef;
          }
          
          if (pageIndex >= 0) {
            scrollToPage(pageIndex + 1);
          }
        }
      });
      list.appendChild(li);
    }
    tocListContainer.appendChild(list);
  } catch (e) {
    console.warn('Outline reading failed:', e);
  }
}

/* ========================================== */
/* Table of Contents and Page Scrolling       */
/* ========================================== */
function scrollToPage(pageNum) {
  const container = document.getElementById(`page-container-${pageNum}`);
  if (container) {
    container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    inputPageNum.value = pageNum;
  }
}

// Track scrolling to update current active page index in toolbar
function updatePageCounterOnScroll() {
  pdfScrollArea.addEventListener('scroll', () => {
    const containers = document.querySelectorAll('.pdf-page-container');
    const scrollOffset = pdfScrollArea.scrollTop + pdfScrollArea.offsetHeight / 3;

    for (const container of containers) {
      const top = container.offsetTop;
      const height = container.offsetHeight;

      if (scrollOffset >= top && scrollOffset <= top + height) {
        const pageNum = parseInt(container.dataset.pageNum);
        if (parseInt(inputPageNum.value) !== pageNum) {
          inputPageNum.value = pageNum;
          currentReadPage = pageNum;
        }
        break;
      }
    }
  });
}

btnPrevPage.addEventListener('click', () => {
  let val = parseInt(inputPageNum.value);
  if (val > 1) {
    scrollToPage(val - 1);
  }
});

btnNextPage.addEventListener('click', () => {
  let val = parseInt(inputPageNum.value);
  if (val < totalPages) {
    scrollToPage(val + 1);
  }
});

inputPageNum.addEventListener('change', () => {
  let val = parseInt(inputPageNum.value);
  if (val >= 1 && val <= totalPages) {
    scrollToPage(val);
  } else {
    inputPageNum.value = 1;
    scrollToPage(1);
  }
});

// Sidebar outline toggle
btnToc.addEventListener('click', () => {
  tocPane.classList.toggle('hidden');
  btnToc.classList.toggle('active');
});

/* ========================================== */
/* Zoom & Rotate Control Handlers             */
/* ========================================== */
function zoomPdf(newScale) {
  pdfScale = Math.min(Math.max(newScale, 0.5), 4.0);
  labelZoom.textContent = `${Math.round(pdfScale * 100)}%`;

  // Instantly scale all containers and drawings visually so scrollbars update immediately
  for (let i = 1; i <= totalPages; i++) {
    const container = document.getElementById(`page-container-${i}`);
    if (container) {
      const origW = parseFloat(container.dataset.origWidth);
      const origH = parseFloat(container.dataset.origHeight);
      if (origW && origH) {
        const newW = origW * pdfScale;
        const newH = origH * pdfScale;
        
        container.style.width = `${newW}px`;
        container.style.height = `${newH}px`;
        
        const canvas = container.querySelector('.pdf-page-canvas');
        if (canvas) {
          canvas.style.width = '100%';
          canvas.style.height = '100%';
        }
        
        const svg = container.querySelector('.drawing-overlay-canvas');
        if (svg) {
          svg.setAttribute('width', newW);
          svg.setAttribute('height', newH);
        }
        
        const textLayer = container.querySelector('.text-layer-overlay');
        if (textLayer) {
          // Scale textLayer visually via CSS transform instead of changing size
          const ratio = pdfScale / renderScale;
          textLayer.style.transform = `scale(${ratio})`;
        }

        // Reposition sticky notes instantly to prevent drifting
        container.querySelectorAll('.sticky-note-bubble').forEach(b => {
          const x = parseFloat(b.dataset.x);
          const y = parseFloat(b.dataset.y);
          if (!isNaN(x) && !isNaN(y)) {
            b.style.left = `${x * pdfScale}px`;
            b.style.top = `${y * pdfScale}px`;
          }
        });

        container.querySelectorAll('.sticky-note-popup').forEach(p => {
          const x = parseFloat(p.dataset.x);
          const y = parseFloat(p.dataset.y);
          if (!isNaN(x) && !isNaN(y)) {
            p.style.left = `${x * pdfScale + 28}px`;
            p.style.top = `${y * pdfScale}px`;
          }
        });
      }
    }
  }

  // Debounce the heavy rendering loop to redraw sharp canvases
  clearTimeout(zoomTimeout);
  zoomTimeout = setTimeout(async () => {
    renderScale = pdfScale;
    await reRenderAllPages();
  }, 300);
}

btnZoomIn.addEventListener('click', () => {
  zoomPdf(pdfScale + 0.25);
});

btnZoomOut.addEventListener('click', () => {
  zoomPdf(pdfScale - 0.25);
});

btnFitWidth.addEventListener('click', () => {
  const container = document.getElementById('page-container-1');
  if (container) {
    const width = container.offsetWidth;
    const viewWidth = pdfScrollArea.clientWidth - 80; // margins
    zoomPdf(pdfScale * (viewWidth / width));
  }
});

btnFitPage.addEventListener('click', () => {
  const container = document.getElementById('page-container-1');
  if (container) {
    const height = container.offsetHeight;
    const viewHeight = pdfScrollArea.clientHeight - 60;
    zoomPdf(pdfScale * (viewHeight / height));
  }
});

btnRotate.addEventListener('click', () => {
  pdfRotation = (pdfRotation + 90) % 360;
  reRenderAllPages();
});

/* ========================================== */
/* Active Annotation Tool State Settings      */
/* ========================================== */
function selectTool(toolName) {
  activeTool = toolName;
  
  // Remove tool class from body
  document.body.className = '';
  document.body.classList.add(`tool-${toolName}`);

  // Highlight button
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.classList.remove('active');
  });

  // Hide popovers
  penPopover.classList.add('hidden');
  highlighterPopover.classList.add('hidden');

  if (toolName === 'pen') {
    btnPen.classList.add('active');
  } else if (toolName === 'highlighter') {
    btnHighlighter.classList.add('active');
  } else if (toolName === 'eraser') {
    btnEraser.classList.add('active');
  } else if (toolName === 'note') {
    btnAddNote.classList.add('active');
  }
}

btnPen.addEventListener('click', (e) => {
  e.stopPropagation();
  if (activeTool === 'pen') {
    penPopover.classList.toggle('hidden');
  } else {
    selectTool('pen');
    penPopover.classList.remove('hidden');
  }
});

btnHighlighter.addEventListener('click', (e) => {
  e.stopPropagation();
  if (activeTool === 'highlighter') {
    highlighterPopover.classList.toggle('hidden');
  } else {
    selectTool('highlighter');
    highlighterPopover.classList.remove('hidden');
  }
});

btnSelect.addEventListener('click', () => selectTool('select'));
btnEraser.addEventListener('click', () => selectTool('eraser'));
btnAddNote.addEventListener('click', () => selectTool('note'));

// Close popovers on page click
document.addEventListener('click', () => {
  penPopover.classList.add('hidden');
  highlighterPopover.classList.add('hidden');
});
penPopover.addEventListener('click', (e) => e.stopPropagation());
highlighterPopover.addEventListener('click', (e) => e.stopPropagation());

// Pen Options
penPopover.querySelectorAll('.color-dot').forEach(dot => {
  dot.addEventListener('click', () => {
    penPopover.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
    dot.classList.add('active');
    penColor = dot.dataset.color;
  });
});

document.getElementById('slider-pen-width').addEventListener('input', (e) => {
  penWidth = parseInt(e.target.value);
  document.getElementById('label-pen-width').textContent = `${penWidth}px`;
});

// Highlighter Options
highlighterPopover.querySelectorAll('.color-dot').forEach(dot => {
  dot.addEventListener('click', () => {
    highlighterPopover.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
    dot.classList.add('active');
    highlighterColor = dot.dataset.color;
  });
});

document.getElementById('slider-highlighter-width').addEventListener('input', (e) => {
  highlighterWidth = parseInt(e.target.value);
  document.getElementById('label-highlighter-width').textContent = `${highlighterWidth}px`;
});

/* ========================================== */
/* PDF SVG Drawing Annotations Mechanics      */
/* ========================================== */
function setupDrawingEventsForPage(svg, container, pageNum, originalViewport) {
  // Capture coordinate helper
  function getSVGCoords(e) {
    const rect = svg.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Convert pixel coordinates (x,y) to SVG viewBox coordinates
    const svgX = x * (originalViewport.width / rect.width);
    const svgY = y * (originalViewport.height / rect.height);
    return { x: svgX, y: svgY };
  }

  // Draw pen / highlight line
  svg.addEventListener('mousedown', (e) => {
    if (activeTool !== 'pen' && activeTool !== 'highlighter') return;
    
    isDrawing = true;
    const coords = getSVGCoords(e);
    currentPathPoints = [coords];

    // Create SVG path element
    currentPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    currentPath.setAttribute('fill', 'none');
    currentPath.setAttribute('stroke-linecap', 'round');
    currentPath.setAttribute('stroke-linejoin', 'round');
    
    const color = activeTool === 'pen' ? penColor : highlighterColor;
    const width = activeTool === 'pen' ? penWidth : highlighterWidth;
    
    currentPath.setAttribute('stroke', color);
    currentPath.setAttribute('stroke-width', width);

    // Initial path point
    currentPath.setAttribute('d', `M ${coords.x} ${coords.y}`);
    svg.appendChild(currentPath);
  });

  svg.addEventListener('mousemove', (e) => {
    if (!isDrawing || !currentPath) return;

    const coords = getSVGCoords(e);
    currentPathPoints.push(coords);

    // Append to path
    let d = currentPath.getAttribute('d');
    d += ` L ${coords.x} ${coords.y}`;
    currentPath.setAttribute('d', d);
  });

  const finishDrawing = () => {
    if (!isDrawing || !currentPath) return;
    isDrawing = false;

    // Store in our database array
    if (currentPathPoints.length > 1) {
      const annotationId = 'ann_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
      currentPath.setAttribute('id', annotationId);
      currentPath.setAttribute('class', 'annotated-path');
      
      // Wire up eraser action for clicking on path
      currentPath.addEventListener('click', (e) => {
        if (activeTool === 'eraser') {
          currentPath.remove();
          removeAnnotationFromDb(pageNum, annotationId);
        }
      });

      const annotation = {
        id: annotationId,
        page: pageNum,
        type: activeTool,
        color: currentPath.getAttribute('stroke'),
        width: parseFloat(currentPath.getAttribute('stroke-width')),
        pathData: currentPath.getAttribute('d')
      };

      saveAnnotationToDb(pageNum, annotation);
    } else {
      currentPath.remove();
    }
    
    currentPath = null;
    currentPathPoints = [];
  };

  svg.addEventListener('mouseup', finishDrawing);
  svg.addEventListener('mouseleave', finishDrawing);

  // Click on Page Container for Sticky Note Comments
  container.addEventListener('click', (e) => {
    if (activeTool !== 'note') return;
    if (e.target.closest('.sticky-note-bubble') || e.target.closest('.sticky-note-popup')) return;

    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Scale independent coordinate inside the 1.0 scale viewport
    const scaleX = x / pdfScale;
    const scaleY = y / pdfScale;

    createStickyNote(pageNum, scaleX, scaleY, '', true);
    selectTool('select'); // Reset back to select tool
  });
}

// Local Database Persistence functions
function saveAnnotationToDb(pageNum, annotation) {
  if (!db.annotations[pdfPath]) {
    db.annotations[pdfPath] = [];
  }
  db.annotations[pdfPath].push(annotation);
  autoSave();
}

function removeAnnotationFromDb(pageNum, annotationId) {
  if (db.annotations[pdfPath]) {
    db.annotations[pdfPath] = db.annotations[pdfPath].filter(a => a.id !== annotationId);
    autoSave();
  }
}

// Create Sticky Note Comment
function createStickyNote(pageNum, x, y, noteText = '', isNew = false) {
  const container = document.getElementById(`page-container-${pageNum}`);
  if (!container) return;

  const noteId = 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

  // Note Bubble Icon
  const bubble = document.createElement('div');
  bubble.className = 'sticky-note-bubble';
  bubble.id = `bubble_${noteId}`;
  bubble.textContent = '💬';
  bubble.dataset.x = x;
  bubble.dataset.y = y;
  
  // Position absolutely based on scale
  bubble.style.left = `${x * pdfScale}px`;
  bubble.style.top = `${y * pdfScale}px`;
  
  container.appendChild(bubble);

  // Note Editor Popup Overlay
  const popup = document.createElement('div');
  popup.className = 'sticky-note-popup hidden';
  popup.id = `popup_${noteId}`;
  popup.dataset.x = x;
  popup.dataset.y = y;
  popup.style.left = `${x * pdfScale + 28}px`;
  popup.style.top = `${y * pdfScale}px`;
  
  popup.innerHTML = `
    <textarea class="sticky-note-textarea" placeholder="Type a comment note...">${noteText}</textarea>
    <div class="sticky-note-actions">
      <button class="btn-note-action btn-note-delete">Remove</button>
      <button class="btn-note-action btn-note-save">Save</button>
    </div>
  `;

  container.appendChild(popup);

  // Toggle Popup
  bubble.addEventListener('click', (e) => {
    e.stopPropagation();
    popup.classList.toggle('hidden');
    if (!popup.classList.contains('hidden')) {
      popup.querySelector('textarea').focus();
    }
  });

  // Save text note
  popup.querySelector('.btn-note-save').addEventListener('click', (e) => {
    e.stopPropagation();
    const text = popup.querySelector('textarea').value.trim();
    if (text) {
      saveOrUpdateNoteInDb(noteId, pageNum, x, y, text);
      popup.classList.add('hidden');
    }
  });

  // Delete note
  popup.querySelector('.btn-note-delete').addEventListener('click', (e) => {
    e.stopPropagation();
    bubble.remove();
    popup.remove();
    removeAnnotationFromDb(pageNum, noteId);
  });

  if (isNew) {
    popup.classList.remove('hidden');
    popup.querySelector('textarea').focus();
  }
}

function saveOrUpdateNoteInDb(noteId, pageNum, x, y, text) {
  if (!db.annotations[pdfPath]) {
    db.annotations[pdfPath] = [];
  }

  const list = db.annotations[pdfPath];
  const exists = list.find(a => a.id === noteId);

  if (exists) {
    exists.text = text;
  } else {
    list.push({
      id: noteId,
      page: pageNum,
      type: 'note',
      x: x,
      y: y,
      text: text
    });
  }
  autoSave();
}

// Load and restore all saved pen draws/highlighters/sticky notes
function restoreAllAnnotations() {
  const list = db.annotations[pdfPath] || [];
  list.forEach(ann => {
    if (ann.type === 'pen' || ann.type === 'highlighter') {
      const svg = document.querySelector(`.drawing-overlay-canvas[data-page-num="${ann.page}"]`);
      if (svg) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('id', ann.id);
        path.setAttribute('class', 'annotated-path');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', ann.color);
        path.setAttribute('stroke-width', ann.width);
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('d', ann.pathData);
        
        path.addEventListener('click', () => {
          if (activeTool === 'eraser') {
            path.remove();
            removeAnnotationFromDb(ann.page, ann.id);
          }
        });
        
        svg.appendChild(path);
      }
    } else if (ann.type === 'note') {
      createStickyNote(ann.page, ann.x, ann.y, ann.text, false);
    }
  });
}

function redrawPageAnnotations(pageNum, svg) {
  svg.innerHTML = '';
  // Remove existing bubble/notes for this page
  const container = document.getElementById(`page-container-${pageNum}`);
  if (container) {
    container.querySelectorAll('.sticky-note-bubble, .sticky-note-popup').forEach(el => el.remove());
  }

  const list = db.annotations[pdfPath] || [];
  list.forEach(ann => {
    if (ann.page === pageNum) {
      if (ann.type === 'pen' || ann.type === 'highlighter') {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('id', ann.id);
        path.setAttribute('class', 'annotated-path');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', ann.color);
        path.setAttribute('stroke-width', ann.width);
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('d', ann.pathData);
        
        path.addEventListener('click', () => {
          if (activeTool === 'eraser') {
            path.remove();
            removeAnnotationFromDb(ann.page, ann.id);
          }
        });
        
        svg.appendChild(path);
      } else if (ann.type === 'note') {
        createStickyNote(ann.page, ann.x, ann.y, ann.text, false);
      }
    }
  });
}

/* ========================================== */
/* Save triggers                              */
/* ========================================== */
async function autoSave() {
  if (api) {
    await api.dbSave(db);
  }
}

btnPdfSave.addEventListener('click', async () => {
  btnPdfSave.textContent = '⏳ Saving...';
  await autoSave();
  setTimeout(() => {
    btnPdfSave.textContent = '💾 Saved';
    setTimeout(() => {
      btnPdfSave.textContent = '💾 Save';
    }, 1000);
  }, 500);
});

/* ========================================== */
/* Read Aloud (Text-to-Speech) for PDF        */
/* ========================================== */
btnPdfTts.addEventListener('click', () => {
  if (isReadingAloud) {
    stopPdfReadAloud();
  } else {
    startPdfReadAloud();
  }
});

async function startPdfReadAloud() {
  isReadingAloud = true;
  btnPdfTts.textContent = '⏹ Stop Read';
  btnPdfTts.classList.add('active');

  // Read current page first
  let pageNum = parseInt(inputPageNum.value);
  await speakPage(pageNum);
}

function stopPdfReadAloud() {
  isReadingAloud = false;
  btnPdfTts.textContent = '🔊 Read Aloud';
  btnPdfTts.classList.remove('active');
  window.speechSynthesis.cancel();
}

async function speakPage(pageNum) {
  if (!isReadingAloud || pageNum > totalPages) {
    stopPdfReadAloud();
    return;
  }

  scrollToPage(pageNum);
  
  // Extract text
  try {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const text = textContent.items.map(item => item.str).join(' ').trim();

    if (!text) {
      // Empty page, skip to next
      speakPage(pageNum + 1);
      return;
    }

    readUtterance = new SpeechSynthesisUtterance(text);
    
    readUtterance.onend = () => {
      if (isReadingAloud) {
        speakPage(pageNum + 1);
      }
    };

    readUtterance.onerror = (e) => {
      console.error('Speech synthesis error in PDF:', e);
      if (isReadingAloud && e.error !== 'interrupted') {
        speakPage(pageNum + 1);
      }
    };

    window.speechSynthesis.speak(readUtterance);

  } catch (error) {
    console.error('Could not speak PDF page:', pageNum, error);
    speakPage(pageNum + 1);
  }
}

// Clean up speech on close
window.addEventListener('beforeunload', () => {
  window.speechSynthesis.cancel();
});

/* ========================================== */
/* Gestures to zoom in and zoom out           */
/* ========================================== */
function setupPinchToZoom() {
  let touchStartDist = 0;
  let touchStartScale = 1.0;

  // Trackpad pinch-to-zoom (wheel + ctrlKey) on window level so it captures anywhere inside the doc frame
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      
      const zoomFactor = 0.03;
      let newScale = pdfScale;
      
      if (e.deltaY < 0) {
        newScale = Math.min(newScale + zoomFactor, 4.0);
      } else {
        newScale = Math.max(newScale - zoomFactor, 0.5);
      }
      
      if (newScale !== pdfScale) {
        zoomPdf(newScale);
      }
    }
  }, { passive: false });

  // Touch Pinch-to-zoom
  pdfScrollArea.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      touchStartDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchStartScale = pdfScale;
    }
  }, { passive: false });

  pdfScrollArea.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && touchStartDist > 0) {
      e.preventDefault();
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      
      const factor = dist / touchStartDist;
      let newScale = Math.min(Math.max(touchStartScale * factor, 0.5), 4.0);
      
      if (Math.abs(newScale - pdfScale) > 0.03) {
        zoomPdf(newScale);
      }
    }
  }, { passive: false });

  pdfScrollArea.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) {
      touchStartDist = 0;
    }
  });
}

/* ========================================== */
/* Initialize Page                            */
/* ========================================== */
init();
updatePageCounterOnScroll();
setupPinchToZoom();

// Fullscreen Auto-hiding Toolbar Logic
function isParentFullscreen() {
  try {
    return window.parent && (window.parent.document.fullscreenElement || window.parent.document.webkitIsFullScreen);
  } catch (e) {
    return false;
  }
}

function checkFullscreenState() {
  const container = document.querySelector('.pdf-viewer-container');
  if (isParentFullscreen()) {
    if (!container.classList.contains('fullscreen-mode')) {
      container.classList.add('fullscreen-mode');
    }
  } else {
    if (container.classList.contains('fullscreen-mode')) {
      container.classList.remove('fullscreen-mode');
      const toolbar = document.querySelector('.pdf-toolbar');
      toolbar.style.opacity = '1';
      toolbar.style.pointerEvents = 'auto';
      toolbar.style.transform = 'translateY(0)';
    }
  }
}

// Track cursor coordinates to fade toolbar in/out in fullscreen
let toolbarTimeout = null;
document.addEventListener('mousemove', (e) => {
  // Forward coordinate details to parent window for unified fullscreen title-bar hover detection
  try {
    if (window.parent && typeof window.parent.handleIframeMouseMove === 'function') {
      window.parent.handleIframeMouseMove({ clientY: e.clientY });
    }
  } catch (err) {}

  const container = document.querySelector('.pdf-viewer-container');
  if (!container.classList.contains('fullscreen-mode')) {
    return;
  }
  
  const toolbar = document.querySelector('.pdf-toolbar');
  
  if (e.clientY < 60) {
    toolbar.style.opacity = '1';
    toolbar.style.pointerEvents = 'auto';
    if (toolbarTimeout) {
      clearTimeout(toolbarTimeout);
      toolbarTimeout = null;
    }
  } else {
    if (!toolbarTimeout) {
      toolbarTimeout = setTimeout(() => {
        // Double check cursor is still away
        toolbar.style.opacity = '0';
        toolbar.style.pointerEvents = 'none';
        toolbarTimeout = null;
      }, 600);
    }
  }
});

// Setup listeners for fullscreen checking
try {
  if (window.parent) {
    window.parent.addEventListener('resize', checkFullscreenState);
  }
} catch (e) {}

// Initialize default tool state
selectTool('select');
document.addEventListener('fullscreenchange', checkFullscreenState);
setInterval(checkFullscreenState, 1000);
