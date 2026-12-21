/**
 * 聊天阅读美化切换器 (st-reeden-reader) v2.0.0
 * - 不破坏原酒馆美化（初雪/地铁站/雨天等）的顶栏、底栏、首页与消息框布局
 * - 「书页背景」与「说话句子样式」分离为两个独立下拉库，导入 .json 主题包自动拆分，支持任意混搭
 * - 支持说话句子简易调色（含水彩笔触图实时染色 + 浓淡调节）与 「...」/『...』 自动识别
 * - 支持导入本地下载字体 (.ttf / .otf / .woff / .woff2) 存入 IndexedDB
 * - 自带可开关悬浮挂件与边看边调小面板（手机触控友好）
 */

const EXT_ID = 'chat_reader_theme_switcher';
const DB_NAME = 'crt_reader_studio_v2';
const STORE_PAGES = 'pages';
const STORE_QUOTES = 'quotes';
const STORE_FONTS = 'fonts';

const STYLE_EL_ID = 'rrt-dynamic-vars';
const EXTRA_STYLE_EL_ID = 'rrt-extra-theme-css';
const PANEL_ID = 'rrt_settings_panel';
const FAB_ID = 'rrt_float_fab';
const SHEET_ID = 'rrt_float_sheet';

const BUILTIN_FONTS = [
  { id: 'builtin-serif', name: '宋体 / 衬线（书页感）', family: '"Songti SC", "Noto Serif SC", "STSong", "Source Han Serif SC", Georgia, serif' },
  { id: 'builtin-sans', name: '黑体 / 无衬线', family: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif' },
  { id: 'builtin-kaiti', name: '楷体 / 霞鹜文楷', family: '"Kaiti SC", "STKaiti", "LXGW WenKai", "KaiTi", serif' },
  { id: 'builtin-inherit', name: '跟随原酒馆字体', family: 'inherit' },
];

const BUILTIN_PAGES = [
  {
    id: 'page-builtin-day',
    name: '内置 · 雾白书页（日）',
    group: 'builtin',
    themeMode: 'light',
    bgColor: '#F2F4F6',
    textColor: '#1A2430',
    mutedColor: '#76869A',
    bgDataUrl: '',
    extraCss: '',
    sizeBytes: 0,
  },
  {
    id: 'page-builtin-warm',
    name: '内置 · 暖米纸张（日）',
    group: 'builtin-warm',
    themeMode: 'light',
    bgColor: '#F7F3EA',
    textColor: '#2B241D',
    mutedColor: '#8A7D6E',
    bgDataUrl: '',
    extraCss: '',
    sizeBytes: 0,
  },
  {
    id: 'page-builtin-night',
    name: '内置 · 深夜书页（夜）',
    group: 'builtin',
    themeMode: 'dark',
    bgColor: '#0D1520',
    textColor: '#D8E1EB',
    mutedColor: '#7E93AA',
    bgDataUrl: '',
    extraCss: '',
    sizeBytes: 0,
  },
];

const BUILTIN_QUOTES = [
  {
    id: 'quote-builtin-hl',
    name: '内置 · 柔雾荧光条',
    group: 'builtin',
    themeMode: 'light',
    mode: 'highlight',
    textColor: '#14202D',
    accentColor: '#234B7A',
    hlDataUrl: '',
    sizeBytes: 0,
  },
  {
    id: 'quote-builtin-ul',
    name: '内置 · 句底彩铅划线',
    group: 'builtin',
    themeMode: 'light',
    mode: 'underline',
    textColor: '#14202D',
    accentColor: '#3B6EA5',
    hlDataUrl: '',
    sizeBytes: 0,
  },
  {
    id: 'quote-builtin-box',
    name: '内置 · 纸笺细框',
    group: 'builtin',
    themeMode: 'light',
    mode: 'box',
    textColor: '#14202D',
    accentColor: '#234B7A',
    hlDataUrl: '',
    sizeBytes: 0,
  },
  {
    id: 'quote-builtin-plain',
    name: '内置 · 纯色强调',
    group: 'builtin',
    themeMode: 'light',
    mode: 'plain',
    textColor: '#234B7A',
    accentColor: '#234B7A',
    hlDataUrl: '',
    sizeBytes: 0,
  },
];

const DEFAULT_SETTINGS = {
  enablePageBg: true,
  enableQuoteStyle: true,
  enableTypography: true,
  showFloatingWidget: true,
  transparentMes: true,
  decorateCornerQuotes: true,
  activePageId: 'page-builtin-day',
  activeQuoteId: 'quote-builtin-hl',
  activeFontId: 'builtin-serif',
  fontSize: 15,
  lineHeight: 1.9,
  letterSpacing: 0.03,
  paraGap: 12,
  textColorOverride: '',
  quoteTextColorOverride: '',
  quoteTintColorOverride: '',
  quoteAlpha: 0.9,
  fabTopPercent: 52,
};

let cachedPages = [];
let cachedQuotes = [];
let cachedFonts = [];
const loadedFontIds = new Set();
const tintCache = new Map();
let chatObserver = null;
let isInitialized = false;
let fallbackSettings = null;
const LS_SETTINGS_KEY = `${EXT_ID}_settings_v2`;

function getContextSafe() {
  try {
    return globalThis.SillyTavern?.getContext?.() ?? null;
  } catch {
    return null;
  }
}

function getSettings() {
  const ctx = getContextSafe();
  if (ctx?.extensionSettings) {
    if (!ctx.extensionSettings[EXT_ID] || typeof ctx.extensionSettings[EXT_ID] !== 'object') {
      ctx.extensionSettings[EXT_ID] = { ...DEFAULT_SETTINGS };
    } else {
      for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
        if (ctx.extensionSettings[EXT_ID][k] === undefined) {
          ctx.extensionSettings[EXT_ID][k] = v;
        }
      }
    }
    return ctx.extensionSettings[EXT_ID];
  }
  if (!fallbackSettings) {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_SETTINGS_KEY) || 'null');
      fallbackSettings = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch {
      fallbackSettings = { ...DEFAULT_SETTINGS };
    }
  }
  return fallbackSettings;
}

function saveSettings() {
  const s = getSettings();
  try {
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
  getContextSafe()?.saveSettingsDebounced?.();
}

/* ==================== IndexedDB 仓库（书页 / 说话样式 / 字体） ==================== */

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PAGES)) db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_QUOTES)) db.createObjectStore(STORE_QUOTES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_FONTS)) db.createObjectStore(STORE_FONTS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result || []); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function dbPut(storeName, record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function dbDelete(storeName, id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function refreshAllLibraries() {
  try {
    const [pages, quotes, fonts] = await Promise.all([
      dbGetAll(STORE_PAGES),
      dbGetAll(STORE_QUOTES),
      dbGetAll(STORE_FONTS),
    ]);
    cachedPages = [...BUILTIN_PAGES, ...pages];
    cachedQuotes = [...BUILTIN_QUOTES, ...quotes];
    cachedFonts = fonts;
  } catch (err) {
    console.warn(`[${EXT_ID}] IndexedDB 读取失败，退回内置预设:`, err);
    cachedPages = [...BUILTIN_PAGES];
    cachedQuotes = [...BUILTIN_QUOTES];
    cachedFonts = [];
  }
}

/* ==================== 颜色、图片压缩与水彩实时染色 ==================== */

function normalizeHex(hex, fallback) {
  if (!hex || typeof hex !== 'string') return fallback;
  const c = hex.trim().replace(/^#/, '');
  if (c.length === 8) return `#${c.slice(2)}`;
  if (c.length === 6 || c.length === 3) return `#${c}`;
  return fallback;
}

function hexToRgba(hex, alpha) {
  const h = normalizeHex(hex, '#234B7A').replace('#', '');
  const full = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function compressImageFile(file, maxWidth, mime, quality, fillHex = null) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = img.width > maxWidth ? (maxWidth / img.width) : 1;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (fillHex) {
      ctx.fillStyle = fillHex;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL(mime, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function tintBrushDataUrl(srcDataUrl, tintHex, alpha) {
  if (!srcDataUrl) return '';
  const key = `${srcDataUrl.slice(0, 48)}|${tintHex || 'orig'}|${alpha}`;
  if (tintCache.has(key)) return tintCache.get(key);

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = srcDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = Math.max(0.05, Math.min(1, Number(alpha) || 1));
  ctx.drawImage(img, 0, 0);

  if (tintHex) {
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = tintHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const out = canvas.toDataURL('image/png');
  if (tintCache.size > 40) tintCache.clear();
  tintCache.set(key, out);
  return out;
}

/* ==================== 导入通用 .json 主题包（自动拆分书页 + 说话样式） ==================== */

async function importThemePackJson(file) {
  const parsed = JSON.parse(await file.text());
  const packGroup = parsed?.packName || file.name.replace(/\.json$/i, '');
  let pageCount = 0;
  let quoteCount = 0;
  let firstPageId = null;
  let firstQuoteId = null;

  const savePage = async (item, idx) => {
    const isDark = item.themeMode === 'dark';
    const rec = {
      id: item.pageId || (item.id ? `page-${item.id}` : `page-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`),
      name: String(item.name || `${packGroup} 书页 #${idx + 1}`),
      group: String(item.group || packGroup),
      themeMode: isDark ? 'dark' : 'light',
      bgColor: normalizeHex(item.bgColor, isDark ? '#0D1520' : '#F2F4F6'),
      textColor: normalizeHex(item.textColor, isDark ? '#D8E1EB' : '#1A2430'),
      mutedColor: normalizeHex(item.mutedColor, isDark ? '#7E93AA' : '#76869A'),
      bgDataUrl: typeof item.bgDataUrl === 'string' ? item.bgDataUrl : '',
      extraCss: typeof item.extraCss === 'string' ? item.extraCss : '',
    };
    rec.sizeBytes = (rec.bgDataUrl?.length || 0) + (rec.extraCss?.length || 0);
    await dbPut(STORE_PAGES, rec);
    pageCount++;
    if (!firstPageId) firstPageId = rec.id;
  };

  const saveQuote = async (item, idx) => {
    const isDark = item.themeMode === 'dark';
    const hasImg = typeof item.hlDataUrl === 'string' && item.hlDataUrl.length > 0;
    const rec = {
      id: item.quoteId || (item.id ? `quote-${item.id}` : `quote-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`),
      name: String(item.quoteName || item.name || `${packGroup} 台词样式 #${idx + 1}`),
      group: String(item.group || packGroup),
      themeMode: isDark ? 'dark' : 'light',
      mode: item.quoteMode || (hasImg ? 'image' : 'highlight'),
      textColor: normalizeHex(item.quoteTextColor || item.textColor, isDark ? '#E8F0F8' : '#14202D'),
      accentColor: normalizeHex(item.accentColor, isDark ? '#7DA4D0' : '#234B7A'),
      hlDataUrl: hasImg ? item.hlDataUrl : '',
    };
    rec.sizeBytes = rec.hlDataUrl?.length || 0;
    await dbPut(STORE_QUOTES, rec);
    quoteCount++;
    if (!firstQuoteId) firstQuoteId = rec.id;
  };

  if (Array.isArray(parsed?.pages)) {
    for (let i = 0; i < parsed.pages.length; i++) await savePage(parsed.pages[i], i);
  }
  if (Array.isArray(parsed?.quotes)) {
    for (let i = 0; i < parsed.quotes.length; i++) await saveQuote(parsed.quotes[i], i);
  }

  // 兼容 themes[] 整包格式（如 Acedia·怠惰·日夜主题包.json）：自动拆分成「书页背景」和「说话样式」两边
  const combined = Array.isArray(parsed?.themes)
    ? parsed.themes
    : (!parsed?.pages && !parsed?.quotes ? (Array.isArray(parsed) ? parsed : [parsed]) : []);

  for (let i = 0; i < combined.length; i++) {
    const item = combined[i];
    if (!item || typeof item !== 'object') continue;
    await savePage(item, i);
    if (item.hlDataUrl || item.quoteMode || item.accentColor || item.quoteTextColor) {
      await saveQuote(item, i);
    }
  }

  return { pageCount, quoteCount, firstPageId, firstQuoteId };
}

/* ==================== 字体文件导入与注册 ==================== */

async function ensureFontLoaded(fontRecord) {
  if (!fontRecord || loadedFontIds.has(fontRecord.id)) return;
  if (!(fontRecord.arrayBuffer instanceof ArrayBuffer)) return;
  try {
    const face = new FontFace(fontRecord.familyName, fontRecord.arrayBuffer.slice(0));
    await face.load();
    document.fonts.add(face);
    loadedFontIds.add(fontRecord.id);
  } catch (err) {
    console.warn(`[${EXT_ID}] 字体加载失败 (${fontRecord.name}):`, err);
  }
}

async function importFontFile(file) {
  const buf = await file.arrayBuffer();
  const baseName = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, '');
  const id = `font-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const familyName = `RRTFont_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
  const rec = {
    id,
    name: baseName,
    familyName,
    arrayBuffer: buf,
    sizeBytes: buf.byteLength,
  };
  await ensureFontLoaded(rec);
  await dbPut(STORE_FONTS, rec);
  return rec;
}

/* ==================== 直角引号「...」/『...』轻量识别 ==================== */

const CORNER_QUOTE_RE = /(「[^「」\n]{1,600}」|『[^『』\n]{1,600}』)/g;

function decorateTextNodes(root) {
  if (!root || !getSettings().enableQuoteStyle || !getSettings().decorateCornerQuotes) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || (!node.nodeValue.includes('「') && !node.nodeValue.includes('『'))) {
        return NodeFilter.FILTER_REJECT;
      }
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest('.rrt-q, q, script, style, textarea, input, code, pre, [contenteditable="true"]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);

  for (const textNode of nodes) {
    const text = textNode.nodeValue;
    CORNER_QUOTE_RE.lastIndex = 0;
    if (!CORNER_QUOTE_RE.test(text)) continue;
    CORNER_QUOTE_RE.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    while ((m = CORNER_QUOTE_RE.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'rrt-q';
      span.textContent = m[0];
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    textNode.parentNode?.replaceChild(frag, textNode);
  }
}

function scanAllChatMessages() {
  const chat = document.getElementById('chat');
  if (!chat) return;
  chat.querySelectorAll('.mes:not([is_system="true"]) .mes_text').forEach(el => decorateTextNodes(el));
}

function startChatObserver() {
  stopChatObserver();
  const chat = document.getElementById('chat');
  if (!chat) return;
  scanAllChatMessages();
  chatObserver = new MutationObserver((mutations) => {
    if (!getSettings().enableQuoteStyle || !getSettings().decorateCornerQuotes) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.classList?.contains('mes_text')) {
          decorateTextNodes(node);
        } else {
          node.querySelectorAll?.('.mes_text').forEach(el => decorateTextNodes(el));
        }
      }
    }
  });
  chatObserver.observe(chat, { childList: true, subtree: true });
}

function stopChatObserver() {
  if (chatObserver) {
    chatObserver.disconnect();
    chatObserver = null;
  }
}

/* ==================== 应用样式 ==================== */

function getActivePage() {
  const s = getSettings();
  return cachedPages.find(p => p.id === s.activePageId) || cachedPages[0] || BUILTIN_PAGES[0];
}

function getActiveQuote() {
  const s = getSettings();
  return cachedQuotes.find(q => q.id === s.activeQuoteId) || cachedQuotes[0] || BUILTIN_QUOTES[0];
}

function clearBodyClasses() {
  const cl = document.body?.classList;
  if (!cl) return;
  cl.remove(
    'rrt-page-on',
    'rrt-quote-on',
    'rrt-typo-on',
    'rrt-text-color-on',
    'rrt-transparent-mes',
    'rrt-qmode-image',
    'rrt-qmode-highlight',
    'rrt-qmode-underline',
    'rrt-qmode-box',
    'rrt-qmode-plain',
    'rrt-qmode-glow',
  );
}

async function applyAppearance() {
  const s = getSettings();
  clearBodyClasses();

  let styleEl = document.getElementById(STYLE_EL_ID);
  let extraEl = document.getElementById(EXTRA_STYLE_EL_ID);

  if (!s.enablePageBg && !s.enableQuoteStyle && !s.enableTypography) {
    if (styleEl) styleEl.textContent = '';
    if (extraEl) extraEl.textContent = '';
    return;
  }

  const page = getActivePage();
  const quote = getActiveQuote();

  // 解析字体
  let fontFamily = BUILTIN_FONTS[0].family;
  const builtinFont = BUILTIN_FONTS.find(f => f.id === s.activeFontId);
  if (builtinFont) {
    fontFamily = builtinFont.family;
  } else {
    const customFont = cachedFonts.find(f => f.id === s.activeFontId);
    if (customFont) {
      await ensureFontLoaded(customFont);
      fontFamily = `"${customFont.familyName}", serif`;
    }
  }

  // 解析文字与说话句子颜色
  const textColor = s.textColorOverride || page.textColor;
  const qText = s.quoteTextColorOverride || quote.textColor;
  const qTint = s.quoteTintColorOverride || quote.accentColor;
  const qAlpha = Math.max(0.1, Math.min(1, Number(s.quoteAlpha) || 0.9));

  let qMode = quote.mode || (quote.hlDataUrl ? 'image' : 'highlight');
  let qImgCss = 'none';
  if (s.enableQuoteStyle && qMode === 'image' && quote.hlDataUrl) {
    if (s.quoteTintColorOverride || qAlpha < 0.99) {
      const tinted = await tintBrushDataUrl(quote.hlDataUrl, s.quoteTintColorOverride || null, qAlpha);
      qImgCss = `url("${tinted}")`;
    } else {
      qImgCss = `url("${quote.hlDataUrl}")`;
    }
  } else if (qMode === 'image') {
    qMode = 'highlight';
  }

  const bgImgCss = page.bgDataUrl ? `url("${page.bgDataUrl}")` : 'none';

  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_EL_ID;
    document.head.appendChild(styleEl);
  }
  if (!extraEl) {
    extraEl = document.createElement('style');
    extraEl.id = EXTRA_STYLE_EL_ID;
    document.head.appendChild(extraEl);
  }

  styleEl.textContent = `
    body {
      --rrt-bg: ${page.bgColor};
      --rrt-bg-img: ${bgImgCss};
      --rrt-mes-bg: transparent;
      --rrt-text: ${textColor};
      --rrt-muted: ${page.mutedColor};
      --rrt-font-family: ${fontFamily};
      --rrt-font-size: ${Number(s.fontSize) || 15}px;
      --rrt-line-height: ${Number(s.lineHeight) || 1.9};
      --rrt-letter-spacing: ${Number(s.letterSpacing) || 0}em;
      --rrt-para-gap: ${Number(s.paraGap) || 12}px;
      --rrt-q-text: ${qText};
      --rrt-q-img: ${qImgCss};
      --rrt-q-bg: ${hexToRgba(qTint, (qAlpha * 0.24).toFixed(2))};
      --rrt-q-bg-soft: ${hexToRgba(qTint, (qAlpha * 0.10).toFixed(2))};
      --rrt-q-border: ${hexToRgba(qTint, (qAlpha * 0.45).toFixed(2))};
      --rrt-q-glow: ${hexToRgba(qTint, (qAlpha * 0.85).toFixed(2))};
    }
  `;

  extraEl.textContent = s.enablePageBg ? (page.extraCss || '') : '';

  if (s.enablePageBg) {
    document.body.classList.add('rrt-page-on');
    if (s.transparentMes) document.body.classList.add('rrt-transparent-mes');
  }
  if (s.enablePageBg || s.textColorOverride) {
    document.body.classList.add('rrt-text-color-on');
  }
  if (s.enableTypography) {
    document.body.classList.add('rrt-typo-on');
  }
  if (s.enableQuoteStyle) {
    document.body.classList.add('rrt-quote-on', `rrt-qmode-${qMode}`);
    if (s.decorateCornerQuotes) scanAllChatMessages();
  }
}

/* ==================== 同步渲染所有面板（扩展菜单 + 悬浮小面板） ==================== */

function fillSelectOptions(sel, items, selectedId, iconFn) {
  if (!sel) return;
  sel.innerHTML = '';
  for (const it of items) {
    const opt = document.createElement('option');
    opt.value = it.id;
    opt.textContent = iconFn ? `${iconFn(it)} ${it.name}` : it.name;
    if (it.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function syncAllUI() {
  const s = getSettings();
  const page = getActivePage();
  const quote = getActiveQuote();
  const allFonts = [...BUILTIN_FONTS, ...cachedFonts];

  for (const rootId of [PANEL_ID, SHEET_ID]) {
    const root = document.getElementById(rootId);
    if (!root) continue;

    const setVal = (sel, v) => { const el = root.querySelector(sel); if (el) el.value = v; };
    const setChk = (sel, v) => { const el = root.querySelector(sel); if (el) el.checked = Boolean(v); };
    const setTxt = (sel, v) => { const el = root.querySelector(sel); if (el) el.textContent = v; };

    setChk('.rrt-in-page-on', s.enablePageBg);
    setChk('.rrt-in-quote-on', s.enableQuoteStyle);
    setChk('.rrt-in-typo-on', s.enableTypography);
    setChk('.rrt-in-fab', s.showFloatingWidget);
    setChk('.rrt-in-trans', s.transparentMes);
    setChk('.rrt-in-corner', s.decorateCornerQuotes);

    fillSelectOptions(root.querySelector('.rrt-in-page'), cachedPages, s.activePageId, it => it.themeMode === 'dark' ? '🌙' : '☀️');
    fillSelectOptions(root.querySelector('.rrt-in-quote'), cachedQuotes, s.activeQuoteId, it => it.mode === 'image' ? '🎨' : '✨');
    fillSelectOptions(root.querySelector('.rrt-in-font'), allFonts, s.activeFontId);

    setVal('.rrt-in-size', s.fontSize);
    setVal('.rrt-in-lh', s.lineHeight);
    setVal('.rrt-in-ls', s.letterSpacing);
    setVal('.rrt-in-pg', s.paraGap);
    setVal('.rrt-in-qalpha', s.quoteAlpha);

    setTxt('.rrt-v-size', `${s.fontSize}px`);
    setTxt('.rrt-v-lh', `${s.lineHeight}`);
    setTxt('.rrt-v-ls', `${s.letterSpacing}em`);
    setTxt('.rrt-v-pg', `${s.paraGap}px`);
    setTxt('.rrt-v-qalpha', `${Math.round((Number(s.quoteAlpha) || 0.9) * 100)}%`);

    setVal('.rrt-in-col-text', s.textColorOverride || page.textColor);
    setVal('.rrt-in-col-qtext', s.quoteTextColorOverride || quote.textColor);
    setVal('.rrt-in-col-qtint', s.quoteTintColorOverride || quote.accentColor);

    const status = root.querySelector('.rrt-status');
    if (status) {
      const pCnt = cachedPages.filter(p => !p.id.startsWith('page-builtin-')).length;
      const qCnt = cachedQuotes.filter(q => !q.id.startsWith('quote-builtin-')).length;
      const fCnt = cachedFonts.length;
      status.textContent = `已导入：${pCnt} 套书页背景 · ${qCnt} 套说话样式 · ${fCnt} 款自定义字体`;
    }
  }

  const fab = document.getElementById(FAB_ID);
  if (fab) fab.style.display = s.showFloatingWidget ? 'flex' : 'none';
}

function toggleDayNightPair() {
  const s = getSettings();
  const curPage = getActivePage();
  const wantMode = curPage.themeMode === 'dark' ? 'light' : 'dark';
  const nextPage = cachedPages.find(p => p.group === curPage.group && p.themeMode === wantMode)
    || cachedPages.find(p => p.themeMode === wantMode);
  if (nextPage) {
    s.activePageId = nextPage.id;
    s.textColorOverride = '';
  }
  const curQuote = getActiveQuote();
  const nextQuote = cachedQuotes.find(q => q.group === curQuote.group && q.themeMode === wantMode);
  if (nextQuote) {
    s.activeQuoteId = nextQuote.id;
    s.quoteTextColorOverride = '';
    s.quoteTintColorOverride = '';
  }
  saveSettings();
  syncAllUI();
  applyAppearance();
}

function bindControlsIn(root) {
  root.querySelector('.rrt-in-page-on')?.addEventListener('change', (e) => {
    getSettings().enablePageBg = e.target.checked;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-quote-on')?.addEventListener('change', (e) => {
    getSettings().enableQuoteStyle = e.target.checked;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-typo-on')?.addEventListener('change', (e) => {
    getSettings().enableTypography = e.target.checked;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-fab')?.addEventListener('change', (e) => {
    getSettings().showFloatingWidget = e.target.checked;
    if (!e.target.checked) document.getElementById(SHEET_ID)?.classList.remove('open');
    saveSettings(); syncAllUI();
  });
  root.querySelector('.rrt-in-trans')?.addEventListener('change', (e) => {
    getSettings().transparentMes = e.target.checked;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-corner')?.addEventListener('change', (e) => {
    getSettings().decorateCornerQuotes = e.target.checked;
    saveSettings(); syncAllUI(); applyAppearance();
  });

  root.querySelector('.rrt-in-page')?.addEventListener('change', (e) => {
    const s = getSettings();
    s.activePageId = e.target.value;
    s.textColorOverride = '';
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-quote')?.addEventListener('change', (e) => {
    const s = getSettings();
    s.activeQuoteId = e.target.value;
    s.quoteTextColorOverride = '';
    s.quoteTintColorOverride = '';
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-font')?.addEventListener('change', (e) => {
    getSettings().activeFontId = e.target.value;
    saveSettings(); syncAllUI(); applyAppearance();
  });

  root.querySelector('.rrt-btn-dn')?.addEventListener('click', toggleDayNightPair);

  const bindRange = (sel, key) => {
    root.querySelector(sel)?.addEventListener('input', (e) => {
      getSettings()[key] = Number(e.target.value);
      saveSettings(); syncAllUI(); applyAppearance();
    });
  };
  bindRange('.rrt-in-size', 'fontSize');
  bindRange('.rrt-in-lh', 'lineHeight');
  bindRange('.rrt-in-ls', 'letterSpacing');
  bindRange('.rrt-in-pg', 'paraGap');
  bindRange('.rrt-in-qalpha', 'quoteAlpha');

  root.querySelector('.rrt-in-col-text')?.addEventListener('input', (e) => {
    getSettings().textColorOverride = e.target.value;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-col-qtext')?.addEventListener('input', (e) => {
    getSettings().quoteTextColorOverride = e.target.value;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-in-col-qtint')?.addEventListener('input', (e) => {
    getSettings().quoteTintColorOverride = e.target.value;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-btn-reset-col')?.addEventListener('click', () => {
    const s = getSettings();
    s.textColorOverride = '';
    s.quoteTextColorOverride = '';
    s.quoteTintColorOverride = '';
    s.quoteAlpha = 0.9;
    saveSettings(); syncAllUI(); applyAppearance();
  });

  // 导入 .json 主题包
  const packInput = root.querySelector('.rrt-file-pack');
  root.querySelector('.rrt-btn-import-pack')?.addEventListener('click', () => packInput?.click());
  packInput?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    try {
      let lastRes = null;
      for (const f of files) lastRes = await importThemePackJson(f);
      await refreshAllLibraries();
      const s = getSettings();
      if (lastRes?.firstPageId) { s.activePageId = lastRes.firstPageId; s.textColorOverride = ''; }
      if (lastRes?.firstQuoteId) { s.activeQuoteId = lastRes.firstQuoteId; s.quoteTextColorOverride = ''; s.quoteTintColorOverride = ''; }
      saveSettings(); syncAllUI(); applyAppearance();
    } catch (err) {
      const st = root.querySelector('.rrt-status');
      if (st) st.textContent = `导入失败：${err?.message || err}`;
    } finally {
      packInput.value = '';
    }
  });

  // 导入本地图片作为书页背景
  const bgInput = root.querySelector('.rrt-file-bg');
  root.querySelector('.rrt-btn-import-bg')?.addEventListener('click', () => bgInput?.click());
  bgInput?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const cur = getActivePage();
      const dataUrl = await compressImageFile(f, 540, 'image/jpeg', 0.82, cur.bgColor);
      const rec = {
        id: `page-img-${Date.now()}`,
        name: f.name.replace(/\.[^.]+$/, ''),
        group: 'custom-bg',
        themeMode: cur.themeMode,
        bgColor: cur.bgColor,
        textColor: cur.textColor,
        mutedColor: cur.mutedColor,
        bgDataUrl: dataUrl,
        extraCss: '',
        sizeBytes: dataUrl.length,
      };
      await dbPut(STORE_PAGES, rec);
      await refreshAllLibraries();
      getSettings().activePageId = rec.id;
      saveSettings(); syncAllUI(); applyAppearance();
    } finally {
      bgInput.value = '';
    }
  });

  // 导入本地字体文件 (.ttf / .otf / .woff / .woff2)
  const fontInput = root.querySelector('.rrt-file-font');
  root.querySelector('.rrt-btn-import-font')?.addEventListener('click', () => fontInput?.click());
  fontInput?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const rec = await importFontFile(f);
      await refreshAllLibraries();
      getSettings().activeFontId = rec.id;
      saveSettings(); syncAllUI(); applyAppearance();
    } catch (err) {
      const st = root.querySelector('.rrt-status');
      if (st) st.textContent = `字体导入失败：${err?.message || err}`;
    } finally {
      fontInput.value = '';
    }
  });

  // 删除当前选中项（仅限用户导入项）
  root.querySelector('.rrt-btn-del-page')?.addEventListener('click', async () => {
    const cur = getActivePage();
    if (cur.id.startsWith('page-builtin-')) return;
    await dbDelete(STORE_PAGES, cur.id);
    await refreshAllLibraries();
    getSettings().activePageId = BUILTIN_PAGES[0].id;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-btn-del-quote')?.addEventListener('click', async () => {
    const cur = getActiveQuote();
    if (cur.id.startsWith('quote-builtin-')) return;
    await dbDelete(STORE_QUOTES, cur.id);
    await refreshAllLibraries();
    getSettings().activeQuoteId = BUILTIN_QUOTES[0].id;
    saveSettings(); syncAllUI(); applyAppearance();
  });
  root.querySelector('.rrt-btn-del-font')?.addEventListener('click', async () => {
    const id = getSettings().activeFontId;
    if (id.startsWith('builtin-')) return;
    await dbDelete(STORE_FONTS, id);
    await refreshAllLibraries();
    getSettings().activeFontId = BUILTIN_FONTS[0].id;
    saveSettings(); syncAllUI(); applyAppearance();
  });
}

function buildControlsHtml(isCompact) {
  return `
    <div class="rrt-box">
      <div class="rrt-row">
        <label class="checkbox_label"><input class="rrt-in-page-on" type="checkbox" /><span>📖 书页背景</span></label>
        <label class="checkbox_label"><input class="rrt-in-quote-on" type="checkbox" /><span>💬 说话样式</span></label>
        <label class="checkbox_label"><input class="rrt-in-typo-on" type="checkbox" /><span>🔤 字体排版</span></label>
      </div>
      <div class="rrt-row">
        <label class="checkbox_label"><input class="rrt-in-trans" type="checkbox" /><span>消息框透出书页</span></label>
        ${isCompact ? '' : '<label class="checkbox_label"><input class="rrt-in-fab" type="checkbox" /><span>显示悬浮挂件</span></label>'}
        <button type="button" class="menu_button rrt-btn-dn">☀️/🌙 切日夜</button>
      </div>

      <div class="rrt-group">
        <div class="rrt-row">
          <span class="rrt-group-title">📖 书页背景（独立混搭）</span>
          <div>
            <button type="button" class="menu_button rrt-btn-import-pack">📥 导入主题包</button>
            <button type="button" class="menu_button rrt-btn-import-bg">🖼 选图</button>
            <button type="button" class="menu_button rrt-btn-del-page">🗑</button>
            <input class="rrt-file-pack" type="file" accept=".json,application/json" multiple style="display:none;" />
            <input class="rrt-file-bg" type="file" accept="image/*" style="display:none;" />
          </div>
        </div>
        <select class="text_pole rrt-in-page"></select>
      </div>

      <div class="rrt-group">
        <div class="rrt-row">
          <span class="rrt-group-title">💬 说话句子特殊样子（独立混搭）</span>
          <button type="button" class="menu_button rrt-btn-del-quote">🗑</button>
        </div>
        <select class="text_pole rrt-in-quote"></select>
        <div class="rrt-colors">
          <label class="rrt-color-item"><span>台词字色</span><input class="rrt-in-col-qtext" type="color" /></label>
          <label class="rrt-color-item"><span>底纹/笔触染色</span><input class="rrt-in-col-qtint" type="color" /></label>
        </div>
        <div class="rrt-slider-row">
          <div class="rrt-slider-head"><span>底纹浓淡</span><span class="rrt-v-qalpha">90%</span></div>
          <input class="rrt-in-qalpha" type="range" min="0.1" max="1" step="0.05" />
        </div>
        <div class="rrt-row">
          <label class="checkbox_label"><input class="rrt-in-corner" type="checkbox" /><span>同时识别「」/『』</span></label>
          <button type="button" class="menu_button rrt-btn-reset-col">恢复原色</button>
        </div>
      </div>

      <div class="rrt-group">
        <div class="rrt-row">
          <span class="rrt-group-title">🔤 字体与排版</span>
          <div>
            <button type="button" class="menu_button rrt-btn-import-font">📥 导入字体</button>
            <button type="button" class="menu_button rrt-btn-del-font">🗑</button>
            <input class="rrt-file-font" type="file" accept=".ttf,.otf,.woff,.woff2" style="display:none;" />
          </div>
        </div>
        <select class="text_pole rrt-in-font"></select>
        <div class="rrt-colors">
          <label class="rrt-color-item"><span>正文字色</span><input class="rrt-in-col-text" type="color" /></label>
        </div>
        <div class="rrt-slider-row">
          <div class="rrt-slider-head"><span>字号</span><span class="rrt-v-size">15px</span></div>
          <input class="rrt-in-size" type="range" min="12" max="22" step="0.5" />
        </div>
        <div class="rrt-slider-row">
          <div class="rrt-slider-head"><span>行距</span><span class="rrt-v-lh">1.9</span></div>
          <input class="rrt-in-lh" type="range" min="1.4" max="2.4" step="0.05" />
        </div>
        <div class="rrt-slider-row">
          <div class="rrt-slider-head"><span>字距</span><span class="rrt-v-ls">0.03em</span></div>
          <input class="rrt-in-ls" type="range" min="0" max="0.15" step="0.01" />
        </div>
        <div class="rrt-slider-row">
          <div class="rrt-slider-head"><span>段落间距</span><span class="rrt-v-pg">12px</span></div>
          <input class="rrt-in-pg" type="range" min="4" max="28" step="1" />
        </div>
      </div>

      <div class="rrt-status"></div>
    </div>
  `;
}

function mountSettingsPanel() {
  const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
  if (!container || document.getElementById(PANEL_ID)) return;

  const wrap = document.createElement('div');
  wrap.id = PANEL_ID;
  wrap.className = 'inline-drawer';
  wrap.innerHTML = `
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>聊天阅读美化切换器</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">${buildControlsHtml(false)}</div>
  `;
  container.appendChild(wrap);
  bindControlsIn(wrap);
}

function mountFloatingWidget() {
  if (document.getElementById(FAB_ID)) return;
  const s = getSettings();

  const fab = document.createElement('div');
  fab.id = FAB_ID;
  fab.title = '聊天阅读美化快捷调节';
  fab.textContent = '✦';
  fab.style.top = `${s.fabTopPercent || 52}%`;
  fab.style.display = s.showFloatingWidget ? 'flex' : 'none';

  const sheet = document.createElement('div');
  sheet.id = SHEET_ID;
  sheet.innerHTML = `
    <div class="rrt-sheet-head">
      <span>✦ 阅读美化实时调参</span>
      <button type="button" class="rrt-btn-close-sheet">收起 ✕</button>
    </div>
    ${buildControlsHtml(true)}
  `;

  document.body.appendChild(fab);
  document.body.appendChild(sheet);
  bindControlsIn(sheet);

  sheet.querySelector('.rrt-btn-close-sheet')?.addEventListener('click', () => {
    sheet.classList.remove('open');
  });

  // 支持上下拖动悬浮球，轻点则展开/收起小面板
  let dragging = false;
  let moved = false;
  let startY = 0;

  const onStart = (y) => { dragging = true; moved = false; startY = y; };
  const onMove = (y) => {
    if (!dragging) return;
    if (Math.abs(y - startY) > 6) moved = true;
    if (!moved) return;
    const pct = Math.max(12, Math.min(86, (y / window.innerHeight) * 100));
    fab.style.top = `${pct}%`;
    getSettings().fabTopPercent = Math.round(pct);
  };
  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    if (moved) {
      saveSettings();
    } else {
      sheet.classList.toggle('open');
      syncAllUI();
    }
  };

  fab.addEventListener('touchstart', (e) => onStart(e.touches[0].clientY), { passive: true });
  fab.addEventListener('touchmove', (e) => onMove(e.touches[0].clientY), { passive: true });
  fab.addEventListener('touchend', onEnd);
  fab.addEventListener('mousedown', (e) => {
    onStart(e.clientY);
    const mm = (ev) => onMove(ev.clientY);
    const mu = () => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); onEnd(); };
    window.addEventListener('mousemove', mm);
    window.addEventListener('mouseup', mu);
  });
}

/* ==================== 启动与生命周期清理 ==================== */

async function initExtension() {
  if (isInitialized) return;
  isInitialized = true;
  await refreshAllLibraries();
  mountSettingsPanel();
  mountFloatingWidget();
  syncAllUI();
  await applyAppearance();
  startChatObserver();
}

export function onDisable() {
  stopChatObserver();
  clearBodyClasses();
  document.getElementById(STYLE_EL_ID)?.remove();
  document.getElementById(EXTRA_STYLE_EL_ID)?.remove();
  document.getElementById(FAB_ID)?.remove();
  document.getElementById(SHEET_ID)?.remove();
}

export function onClean() {
  onDisable();
  document.getElementById(PANEL_ID)?.remove();
  isInitialized = false;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initExtension(); }, { once: true });
  } else {
    initExtension();
  }
}
