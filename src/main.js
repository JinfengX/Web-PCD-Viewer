import { PointCloudViewer } from './viewer.js';
import { parsePLYFromFile, parsePLYFromURL } from './plyParser.js';

const state = {
  files: [],
  index: -1,
  cache: new Map(), // key -> { positions, colors, count, bounds }
  pivotMode: 'cloud',
  customPivot: [0,0,0],
  serverTree: null,
  currentDirPath: '',
  noRecenter: true,
};

function fileKey(f){
  if (f && f.__remote && f.url) return `url:${f.url}`;
  if (f instanceof File || (f && typeof f.lastModified === 'number')) {
    return `${f.name}|${f.size}|${f.lastModified}`;
  }
  return f && f.name ? `name:${f.name}` : Math.random().toString(36).slice(2);
}

function bytesToStr(n){
  if (n < 1024) return `${n}B`;
  if (n < 1024*1024) return `${(n/1024).toFixed(1)}KB`;
  if (n < 1024*1024*1024) return `${(n/1024/1024).toFixed(1)}MB`;
  return `${(n/1024/1024/1024).toFixed(1)}GB`;
}

function buildListPanel(panel, files) {
  panel.innerHTML = '';
  files.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.dataset.index = i;
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = f.webkitRelativePath || f.displayPath || f.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = f.__remote ? '远程' : bytesToStr(f.size);
    row.appendChild(name); row.appendChild(meta);
    row.addEventListener('click', () => selectIndex(i));
    panel.appendChild(row);
  });
}

function highlightActive(panel, idx){
  panel.querySelectorAll('.list-item').forEach(el => el.classList.remove('active'));
  const el = panel.querySelector(`.list-item[data-index="${idx}"]`);
  if (el) el.classList.add('active');
}

let viewer;
let listPanel, fileInfoEl, pointSizeEl, pointShapeEl, bgColorEl, pivotModeEl, pivotXEl, pivotYEl, pivotZEl, pivotCustomEl;
let controlModeEl, upAxisEl;
let importBtn, importCaret, importMenu, importFilesBtn, importFolderBtn;
let prevBtn, nextBtn, fitBtn, resetBtn;
let dirTreeEl, dirInfoEl, fileListEl;
let gridVisibleEl, gridSizeEl, gridStepEl, gridYEl;
let worldAxesVisibleEl, pivotAxesVisibleEl, pivotAxesStyleEl;
let displayBtn, displayMenu;
let displayTabs;
let noRecenterEl;
let sidebarWidthEl, sidebarWidthValEl;
let langSelectEl;

// Apply grid params from UI controls (top-level so init can use it)
function applyGridFromUI(){
  if (!viewer) return;
  const size = (typeof gridSizeEl !== 'undefined' && gridSizeEl) ? parseFloat(gridSizeEl.value) || 10 : 10;
  const step = (typeof gridStepEl !== 'undefined' && gridStepEl) ? parseFloat(gridStepEl.value) || 1 : 1;
  const y = (typeof gridYEl !== 'undefined' && gridYEl) ? parseFloat(gridYEl.value) || 0 : 0;
  viewer.setGridParams({ size, step, y });
}

async function selectIndex(idx){
  if (idx < 0 || idx >= state.files.length) return;
  const was = state.index;
  state.index = idx;
  highlightActive(fileListEl || listPanel, idx);
  const f = state.files[idx];
  fileInfoEl.textContent = `加载中: ${f.name}`;
  const key = fileKey(f);
  let data = state.cache.get(key);
  if (!data) {
    try {
      if (f.__remote) data = await parsePLYFromURL(f.url);
      else data = await parsePLYFromFile(f);
      state.cache.set(key, data);
    } catch (err) {
      console.error(err);
      fileInfoEl.textContent = `解析失败: ${f.name}`;
      return;
    }
  }

  viewer.setData(data.positions, data.colors, data.count);
  if (data.bounds && data.bounds.radius) {
    viewer.setAxesLengthFromRadius(data.bounds.radius);
  }
  // Apply model recentering and pivot per current settings
  applyRecenterAndPivot(data);
  // On first load, fit distance once so the model is framed sensibly.
  if (was === -1) {
    viewer.fitToBounds(data.bounds);
  }
  const name = f.webkitRelativePath || f.name;
  fileInfoEl.textContent = `${idx+1}/${state.files.length} - ${name} - 点数: ${data.count}`;
}

function prev(){ if (state.index > 0) selectIndex(state.index-1); }
function next(){ if (state.index < state.files.length-1) selectIndex(state.index+1); }

function onFilesSelected(fileList){
  if (!fileList || fileList.length === 0) {
    // User cancelled the dialog or no new selection; keep current list intact.
    return;
  }
  const fs = Array.from(fileList).filter(f => /\.ply$/i.test(f.name));
  fs.sort((a,b) => (a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name));
  state.serverTree = null; // switch to local mode
  if (fs.length === 0) {
    // No .ply files selected; do not clear existing list.
    fileInfoEl.textContent = '未找到 .ply 文件';
    return;
  }
  state.files = fs;
  buildListPanel(fileListEl || listPanel, fs);
  selectIndex(0);
}

// Load server list (if server provides /api/list)
async function tryLoadServerList() {
  try {
    const res = await fetch('/api/list', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    state.serverTree = data.tree || [];
    // render tree collapsed at first level
    if (dirTreeEl) renderDirTree(dirTreeEl, state.serverTree);
    state.currentDirPath = '';
    const files = filesInDir(state.currentDirPath);
    if (files.length === 0) return false;
    state.files = files;
    buildListPanel(fileListEl || listPanel, files);
    selectIndex(0);
    fileInfoEl.textContent = `已加载服务器目录`;
    return true;
  } catch (e) {
    console.warn('服务器列表加载失败', e);
    return false;
  }
}

function setupUI(){
  const fileInputFiles = document.getElementById('fileInputFiles');
  const fileInputDir = document.getElementById('fileInputDir');
  importBtn = document.getElementById('importBtn');
  importCaret = document.getElementById('importCaret');
  importMenu = document.getElementById('importMenu');
  importFilesBtn = document.getElementById('importFiles');
  importFolderBtn = document.getElementById('importFolder');
  listPanel = document.getElementById('listPanel');
  dirTreeEl = document.getElementById('dirTree');
  dirInfoEl = document.getElementById('dirInfo');
  fileListEl = document.getElementById('fileList');
  fileInfoEl = document.getElementById('fileInfo');
  pointSizeEl = document.getElementById('pointSize');
  pointShapeEl = document.getElementById('pointShape');
  bgColorEl = document.getElementById('bgColor');
  pivotModeEl = document.getElementById('pivotMode');
  controlModeEl = document.getElementById('controlMode');
  upAxisEl = document.getElementById('upAxis');
  noRecenterEl = document.getElementById('noRecenter');
  gridVisibleEl = document.getElementById('gridVisible');
  gridSizeEl = document.getElementById('gridSize');
  gridStepEl = document.getElementById('gridStep');
  gridYEl = document.getElementById('gridY');
  worldAxesVisibleEl = document.getElementById('worldAxesVisible');
  pivotAxesVisibleEl = document.getElementById('pivotAxesVisible');
  pivotAxesStyleEl = document.getElementById('pivotAxesStyle');
  displayBtn = document.getElementById('displayBtn');
  displayMenu = document.getElementById('displayMenu');
  displayTabs = Array.from(displayMenu.querySelectorAll('.tab'));
  sidebarWidthEl = document.getElementById('sidebarWidth');
  sidebarWidthValEl = document.getElementById('sidebarWidthVal');
  langSelectEl = document.getElementById('langSelect');
  pivotXEl = document.getElementById('pivotX');
  pivotYEl = document.getElementById('pivotY');
  pivotZEl = document.getElementById('pivotZ');
  pivotCustomEl = document.getElementById('pivotCustom');
  prevBtn = document.getElementById('prevBtn');
  nextBtn = document.getElementById('nextBtn');
  fitBtn = document.getElementById('fitBtn');
  resetBtn = document.getElementById('resetBtn');

  fileInputFiles.addEventListener('change', e => onFilesSelected(e.target.files));
  fileInputDir.addEventListener('change', e => onFilesSelected(e.target.files));
  // Reset file inputs after handling to allow reselecting same path and to avoid stale handles
  fileInputFiles.addEventListener('change', () => { try { fileInputFiles.value=''; } catch {} });
  fileInputDir.addEventListener('change', () => { try { fileInputDir.value=''; } catch {} });
  // Import UI behavior
  function openMenu(){ importMenu.classList.remove('hidden'); }
  function closeMenu(){ importMenu.classList.add('hidden'); }
  importBtn.addEventListener('click', () => { fileInputFiles.click(); });
  importCaret.addEventListener('click', (e) => { e.stopPropagation(); openMenu(); });
  importFilesBtn.addEventListener('click', () => { closeMenu(); fileInputFiles.click(); });
  importFolderBtn.addEventListener('click', () => { closeMenu(); fileInputDir.click(); });
  document.addEventListener('click', (e) => {
    if (!importMenu.classList.contains('hidden')) {
      // close if clicking outside the menu or caret
      const within = importMenu.contains(e.target) || importCaret.contains(e.target);
      if (!within) closeMenu();
    }
  });
  prevBtn.addEventListener('click', prev);
  nextBtn.addEventListener('click', next);

  pointSizeEl.addEventListener('input', () => {
    const v = parseFloat(pointSizeEl.value);
    viewer.setPointSize(v);
  });
  pointShapeEl.addEventListener('change', () => {
    viewer.setPointShape(pointShapeEl.value);
  });
  bgColorEl.addEventListener('input', () => {
    viewer.setBackground(bgColorEl.value);
  });
  pivotModeEl.addEventListener('change', () => {
    state.pivotMode = pivotModeEl.value;
    pivotCustomEl.classList.toggle('show', state.pivotMode === 'custom');
    // Re-apply pivot without changing rotation/distance
    if (state.index >= 0) {
      const f = state.files[state.index];
      const data = state.cache.get(fileKey(f));
      if (data) applyRecenterAndPivot(data);
    }
  });
  noRecenterEl.addEventListener('change', () => {
    state.noRecenter = !!noRecenterEl.checked;
    if (state.index >= 0) {
      const f = state.files[state.index];
      const data = state.cache.get(fileKey(f));
      if (data) applyRecenterAndPivot(data);
    }
  });
  controlModeEl.addEventListener('change', () => {
    viewer.setControlMode(controlModeEl.value);
  });
  upAxisEl.addEventListener('change', () => {
    viewer.setUpAxis(upAxisEl.value);
  });
  // Grid controls
  gridVisibleEl.addEventListener('change', () => {
    viewer.setGridVisible(gridVisibleEl.checked);
  });
  gridSizeEl.addEventListener('change', applyGridFromUI);
  gridStepEl.addEventListener('change', applyGridFromUI);
  gridYEl.addEventListener('change', applyGridFromUI);
  // Axes controls
  worldAxesVisibleEl.addEventListener('change', () => viewer.setWorldAxesVisible(worldAxesVisibleEl.checked));
  pivotAxesVisibleEl.addEventListener('change', () => viewer.setPivotAxesVisible(pivotAxesVisibleEl.checked));
  pivotAxesStyleEl.addEventListener('change', () => viewer.setPivotAxesDashed(pivotAxesStyleEl.value === 'dashed'));
  // Display menu toggle
  function closeDisplayMenu(){ displayMenu.classList.add('hidden'); }
  function openDisplayMenu(){ displayMenu.classList.remove('hidden'); }
  displayBtn.addEventListener('click', (e) => { e.stopPropagation(); openDisplayMenu(); });
  document.addEventListener('click', (e) => {
    if (!displayMenu.classList.contains('hidden')) {
      const within = displayMenu.contains(e.target) || displayBtn.contains(e.target);
      if (!within) closeDisplayMenu();
    }
  });
  // Tabs switching
  function activateTab(name){
    displayTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    displayMenu.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  }
  displayTabs.forEach(t => t.addEventListener('click', (e)=>{ activateTab(t.dataset.tab); }));
  activateTab('render');
  // Sidebar width control
  function applySidebarWidthFromUI(){
    const v = parseInt(sidebarWidthEl.value, 10) || 260;
    document.documentElement.style.setProperty('--sidebar-width', v + 'px');
    if (sidebarWidthValEl) sidebarWidthValEl.textContent = v + 'px';
    try { localStorage.setItem('sidebarWidth', String(v)); } catch {}
  }
  if (sidebarWidthEl) {
    const saved = parseInt((localStorage.getItem('sidebarWidth')||''), 10);
    if (!isNaN(saved)) {
      sidebarWidthEl.value = String(saved);
      if (sidebarWidthValEl) sidebarWidthValEl.textContent = saved + 'px';
      document.documentElement.style.setProperty('--sidebar-width', saved + 'px');
    } else {
      applySidebarWidthFromUI();
    }
    sidebarWidthEl.addEventListener('input', applySidebarWidthFromUI);
    sidebarWidthEl.addEventListener('change', applySidebarWidthFromUI);
  }
  // Language toggle
  if (langSelectEl) {
    const savedLang = localStorage.getItem('lang') || 'zh';
    langSelectEl.value = savedLang;
    applyI18n(savedLang);
    langSelectEl.addEventListener('change', () => {
      const lang = langSelectEl.value || 'en';
      localStorage.setItem('lang', lang);
      applyI18n(lang);
    });
  }
  document.getElementById('applyPivot').addEventListener('click', () => {
    const x = parseFloat(pivotXEl.value)||0;
    const y = parseFloat(pivotYEl.value)||0;
    const z = parseFloat(pivotZEl.value)||0;
    state.customPivot = [x,y,z];
    viewer.setPivotPreserveCamera(x,y,z);
  });
  fitBtn.addEventListener('click', () => {
    if (state.index < 0) return;
    const f = state.files[state.index];
    const data = state.cache.get(fileKey(f));
    if (data) viewer.fitToBounds(data.bounds);
  });
  resetBtn.addEventListener('click', () => {
    // Reset rotation and distance; keep pivot per mode
    viewer.rotation = new Float32Array([0,0,0,1]);
    if (state.index >= 0) {
      const f = state.files[state.index];
      const data = state.cache.get(fileKey(f));
      if (data) viewer.fitToBounds(data.bounds);
    } else {
      viewer.distance = 2;
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
  });
}

function init(){
  const canvas = document.getElementById('glCanvas');
  try {
    viewer = new PointCloudViewer(canvas);
  } catch (e) {
    const msg = '初始化失败：' + (e && e.message ? e.message : e);
    const info = document.getElementById('fileInfo');
    if (info) info.textContent = msg;
    console.error(msg);
    throw e;
  }
  // Defaults
  viewer.setPointSize(parseFloat(document.getElementById('pointSize').value));
  viewer.setPointShape(document.getElementById('pointShape').value);
  viewer.setBackground(document.getElementById('bgColor').value);
  state.pivotMode = document.getElementById('pivotMode').value;
  viewer.setControlMode(document.getElementById('controlMode').value);
  viewer.setUpAxis(document.getElementById('upAxis').value);
  state.noRecenter = !!document.getElementById('noRecenter').checked;
  // Initialize enhancement controls
  viewer.setGridVisible(gridVisibleEl.checked);
  applyGridFromUI();
  viewer.setWorldAxesVisible(worldAxesVisibleEl.checked);
  viewer.setPivotAxesVisible(pivotAxesVisibleEl.checked);
  viewer.setPivotAxesDashed(pivotAxesStyleEl.value === 'dashed');
}

window.addEventListener('DOMContentLoaded', () => {
  setupUI();
  init();
  // Try server list, fall back to manual import
  tryLoadServerList();
});

// ---------- i18n ----------
const I18N = {
  en: {
    importBtn: 'Import',
    importFiles: 'Import Files…',
    importFolder: 'Import Folder…',
    prevTitle: 'Previous (←)',
    nextTitle: 'Next (→)',
    notLoaded: 'Not Loaded',
    pivot: 'Pivot',
    opt_origin: 'Origin',
    opt_cloud: 'Cloud Center',
    opt_custom: 'Custom',
    fit: 'Fit',
    reset: 'Reset',
    lang: 'Language',
    more: 'More Settings',
    tab_render: 'Render',
    tab_camera: 'Camera',
    tab_pivot: 'Center',
    tab_grid: 'Grid',
    tab_axes: 'Axes',
    bg: 'Background',
    shape: 'Shape',
    opt_round: 'Round',
    opt_square: 'Square',
    size: 'Size',
    sidebarW: 'Sidebar Width',
    ctrlMode: 'Control Mode',
    opt_arcball: 'Arcball',
    opt_turntable: 'Turntable',
    upAxis: 'Up Axis',
    noRecenter: 'Do not recenter model',
    pivotNote: 'Effective when Pivot = Custom',
    showGrid: 'Show Grid',
    worldAxes: 'World Axes',
    pivotAxes: 'Pivot Axes',
    style: 'Style',
    opt_dashed: 'Dashed',
    opt_solid: 'Solid',
    remote: 'Remote',
    reveal: 'Reveal'
  },
  zh: {
    importBtn: '导入',
    importFiles: '导入文件…',
    importFolder: '导入文件夹…',
    prevTitle: '上一文件 (←)',
    nextTitle: '下一文件 (→)',
    notLoaded: '未加载',
    pivot: '旋转中心',
    opt_origin: '原点',
    opt_cloud: '点云中心',
    opt_custom: '自定义',
    fit: '自适应',
    reset: '重置',
    lang: '语言',
    more: '更多设置',
    tab_render: '渲染',
    tab_camera: '相机',
    tab_pivot: '中心',
    tab_grid: '网格',
    tab_axes: '坐标系',
    bg: '背景',
    shape: '形状',
    opt_round: '圆形',
    opt_square: '方形',
    size: '大小',
    sidebarW: '侧栏宽度',
    ctrlMode: '旋转模式',
    opt_arcball: '球面',
    opt_turntable: '转台',
    upAxis: '上轴',
    noRecenter: '不要平移模型',
    pivotNote: '设置“旋转中心 = 自定义”后生效',
    showGrid: '显示网格',
    worldAxes: '世界坐标系',
    pivotAxes: '旋转坐标系',
    style: '样式',
    opt_dashed: '虚线',
    opt_solid: '实线',
    remote: '远程',
    reveal: '显示'
  }
};

function t(k){
  const lang = (langSelectEl && langSelectEl.value) || localStorage.getItem('lang') || 'zh';
  return (I18N[lang] && I18N[lang][k]) || k;
}

function applyI18n(lang){
  const L = I18N[lang] || I18N.zh;
  // Top
  const importBtnEl = document.getElementById('importBtn'); if (importBtnEl) importBtnEl.textContent = L.importBtn;
  const importFilesEl = document.getElementById('importFiles'); if (importFilesEl) importFilesEl.textContent = L.importFiles;
  const importFolderEl = document.getElementById('importFolder'); if (importFolderEl) importFolderEl.textContent = L.importFolder;
  const prevBtnEl = document.getElementById('prevBtn'); if (prevBtnEl) prevBtnEl.title = L.prevTitle;
  const nextBtnEl = document.getElementById('nextBtn'); if (nextBtnEl) nextBtnEl.title = L.nextTitle;
  const fileInfo = document.getElementById('fileInfo'); if (fileInfo && (!fileInfo.textContent || /未加载|Not Loaded/.test(fileInfo.textContent))) fileInfo.textContent = L.notLoaded;
  const i_pivot = document.getElementById('i_pivot'); if (i_pivot) i_pivot.textContent = L.pivot;
  const i_opt_origin = document.getElementById('i_opt_origin'); if (i_opt_origin) i_opt_origin.textContent = L.opt_origin;
  const i_opt_cloud = document.getElementById('i_opt_cloud'); if (i_opt_cloud) i_opt_cloud.textContent = L.opt_cloud;
  const i_opt_custom = document.getElementById('i_opt_custom'); if (i_opt_custom) i_opt_custom.textContent = L.opt_custom;
  const fitBtnEl = document.getElementById('fitBtn'); if (fitBtnEl) { fitBtnEl.textContent = L.fit; fitBtnEl.title = L.fit; }
  const resetBtnEl = document.getElementById('resetBtn'); if (resetBtnEl) { resetBtnEl.textContent = L.reset; resetBtnEl.title = L.reset; }
  const i_lang = document.getElementById('i_lang'); if (i_lang) i_lang.textContent = L.lang;
  const displayBtnEl = document.getElementById('displayBtn'); if (displayBtnEl) displayBtnEl.textContent = L.more;
  // Tabs
  const tb = (id, val)=>{ const el=document.getElementById(id); if (el) el.textContent = val; };
  tb('tab_render_btn', L.tab_render); tb('tab_camera_btn', L.tab_camera); tb('tab_pivot_btn', L.tab_pivot); tb('tab_grid_btn', L.tab_grid); tb('tab_axes_btn', L.tab_axes);
  // Render panel
  const i_bg = document.getElementById('i_bg'); if (i_bg) i_bg.textContent = L.bg;
  const i_shape = document.getElementById('i_shape'); if (i_shape) i_shape.textContent = L.shape;
  const i_opt_round = document.getElementById('i_opt_round'); if (i_opt_round) i_opt_round.textContent = L.opt_round;
  const i_opt_square = document.getElementById('i_opt_square'); if (i_opt_square) i_opt_square.textContent = L.opt_square;
  const i_size = document.getElementById('i_size'); if (i_size) i_size.textContent = L.size;
  const i_sidebarW = document.getElementById('i_sidebarW'); if (i_sidebarW) i_sidebarW.textContent = L.sidebarW;
  // Camera panel
  const i_ctrlMode = document.getElementById('i_ctrlMode'); if (i_ctrlMode) i_ctrlMode.textContent = L.ctrlMode;
  const i_opt_arcball = document.getElementById('i_opt_arcball'); if (i_opt_arcball) i_opt_arcball.textContent = L.opt_arcball;
  const i_opt_turntable = document.getElementById('i_opt_turntable'); if (i_opt_turntable) i_opt_turntable.textContent = L.opt_turntable;
  const i_upAxis = document.getElementById('i_upAxis'); if (i_upAxis) i_upAxis.textContent = L.upAxis;
  const i_noRecenter_label = document.getElementById('i_noRecenter_label'); if (i_noRecenter_label) i_noRecenter_label.firstChild && (i_noRecenter_label.firstChild.textContent = L.noRecenter + ' ');
  // Pivot panel
  const i_pivotNote = document.getElementById('i_pivotNote'); if (i_pivotNote) i_pivotNote.textContent = L.pivotNote;
  const applyPivotBtn = document.getElementById('applyPivot'); if (applyPivotBtn) applyPivotBtn.textContent = (lang==='en' ? 'Set Target' : '设为目标点');
  // Grid panel
  const i_showGrid = document.getElementById('i_showGrid'); if (i_showGrid) i_showGrid.textContent = L.showGrid;
  // Axes panel
  const i_worldAxes = document.getElementById('i_worldAxes'); if (i_worldAxes) i_worldAxes.textContent = L.worldAxes;
  const i_pivotAxes = document.getElementById('i_pivotAxes'); if (i_pivotAxes) i_pivotAxes.textContent = L.pivotAxes;
  const i_style = document.getElementById('i_style'); if (i_style) i_style.textContent = L.style;
  const i_opt_dashed = document.getElementById('i_opt_dashed'); if (i_opt_dashed) i_opt_dashed.textContent = L.opt_dashed;
  const i_opt_solid = document.getElementById('i_opt_solid'); if (i_opt_solid) i_opt_solid.textContent = L.opt_solid;
}

// Apply recentering and pivot target using current UI settings without altering rotation/distance
function applyRecenterAndPivot(data){
  const c = data.bounds.center;
  const recenter = !state.noRecenter;
  if (recenter) viewer.setModelTranslation(-c[0], -c[1], -c[2]);
  else viewer.setModelTranslation(0,0,0);

  if (state.pivotMode === 'custom') {
    const x = parseFloat(pivotXEl.value)||0;
    const y = parseFloat(pivotYEl.value)||0;
    const z = parseFloat(pivotZEl.value)||0;
    state.customPivot = [x,y,z];
    viewer.setTarget(x,y,z);
  } else if (state.pivotMode === 'origin') {
    viewer.setTarget(0,0,0);
  } else if (state.pivotMode === 'cloud') {
    if (recenter) viewer.setTarget(0,0,0); else viewer.setTarget(c[0], c[1], c[2]);
  }
}

// -------- Directory tree helpers --------
function renderDirTree(container, tree){
  container.innerHTML = '';
  const rootRow = document.createElement('div');
  rootRow.className = 'dir-node' + (state.currentDirPath==='' ? ' active' : '');
  const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '▾';
  const icon = document.createElement('span'); icon.textContent = '📁';
  const name = document.createElement('span'); name.className = 'dir-name'; name.textContent = '根目录';
  rootRow.appendChild(chev); rootRow.appendChild(icon); rootRow.appendChild(name);
  rootRow.addEventListener('click', () => { state.currentDirPath=''; updateDirSelection(); });
  container.appendChild(rootRow);
  const kids = document.createElement('div'); kids.className = 'dir-children';
  container.appendChild(kids);
  // 仅渲染目录节点，避免与下方文件列表重复
  (tree||[]).forEach(node => { if (node.type === 'dir') kids.appendChild(renderDirNode(node)); });
}

function renderDirNode(node){
  const wrap = document.createElement('div');
  if (node.type === 'dir') {
    const row = document.createElement('div');
    row.className = 'dir-node' + (node.path===state.currentDirPath ? ' active' : '');
    const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = node._expanded ? '▾' : '▸';
    const icon = document.createElement('span'); icon.textContent = '📁';
    const name = document.createElement('span'); name.className = 'dir-name'; name.textContent = node.name;
    row.appendChild(chev); row.appendChild(icon); row.appendChild(name);
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      node._expanded = !node._expanded;
      state.currentDirPath = node.path || '';
      updateDirSelection();
    });
    wrap.appendChild(row);
    const childWrap = document.createElement('div'); childWrap.className = 'dir-children';
    if (node._expanded) {
      (node.children||[]).forEach(ch => childWrap.appendChild(renderDirNode(ch)));
    }
    wrap.appendChild(childWrap);
  } else {
    // 不在目录树中渲染文件节点，文件仅在下方列表显示
  }
  return wrap;
}

function updateDirSelection(){
  // expand nodes along current path
  function expandPath(nodes, target){
    for (const n of nodes) {
      if (n.type === 'dir') {
        if (target === '' || target === n.path || target.startsWith((n.path||'') + (n.path?'/' : ''))) n._expanded = true;
        expandPath(n.children||[], target);
      }
    }
  }
  expandPath(state.serverTree||[], state.currentDirPath);
  if (dirTreeEl) renderDirTree(dirTreeEl, state.serverTree||[]);
  const files = filesInDir(state.currentDirPath);
  state.files = files;
  buildListPanel(fileListEl || listPanel, files);
  dirInfoEl && (dirInfoEl.textContent = `目录: /${state.currentDirPath}  文件: ${files.length}`);
}

function filesInDir(dirPath){
  const out = [];
  function collectAll(nodes){
    for (const n of (nodes||[])) {
      if (n.type === 'file') out.push(n);
      else if (n.type === 'dir') collectAll(n.children||[]);
    }
  }
  function collectOneLevel(nodes){
    for (const n of (nodes||[])) { if (n.type === 'file') out.push(n); }
  }
  function locateAndCollect(nodes){
    for (const n of (nodes||[])) {
      if (n.type === 'dir') {
        const p = n.path || '';
        if ((dirPath||'') === p) {
          // 在选中目录下，收集一层文件（不递归），避免和下级目录重复感过强
          collectOneLevel(n.children||[]);
          return true;
        }
        if (locateAndCollect(n.children||[])) return true;
      }
    }
    return false;
  }
  if (dirPath === '') {
    // 根目录：收集全部子目录中的文件，避免根目录“看起来没有文件”的困惑
    collectAll(state.serverTree||[]);
  } else {
    locateAndCollect(state.serverTree||[]);
  }
  // 去重（按 path）并映射到前端文件对象
  const seen = new Set();
  const files = [];
  for (const f of out) {
    if (!f || !f.path) continue;
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    files.push({ __remote: true, name: f.name, url: '/data/' + f.path, size: f.size, displayPath: f.path });
  }
  files.sort((a,b)=> (a.displayPath||a.name).localeCompare(b.displayPath||b.name));
  return files;
}

function dirOf(p){
  const i = (p||'').lastIndexOf('/');
  return i === -1 ? '' : (p.slice(0, i));
}
