/**
 * 聊天阅读美化切换器 (st-reeden-reader)
 * - 仅作用于聊天区 (#chat)，兼容任意原酒馆美化主题（顶栏/底栏/首页/设置页不动）
 * - 使用通用轻量 .json 主题包格式（不限 Reeden，任何风格的聊天美化都能导入、随时切换）
 * - 支持在面板内直接上传背景图/卷首装饰图（自动压缩存 IndexedDB，不卡、不占 settings.json）
 * - 支持多套主题随时切换、日夜一键切换、导出备份，以及字体/字号/行距/字距/段距/边距/颜色实时微调
 */

const EXT_ID = 'chat_reader_theme_switcher';
const DB_NAME = 'crt_theme_library_v1';
const DB_STORE = 'themes';
const STYLE_EL_ID = 'rrt-dynamic-vars';
const EXTRA_STYLE_EL_ID = 'rrt-extra-theme-css';
const PANEL_ID = 'rrt_settings_panel';

const FONT_PRESETS = {
  serif: '"Songti SC", "Noto Serif SC", "STSong", "Source Han Serif SC", Georgia, serif',
  sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  kaiti: '"Kaiti SC", "STKaiti", "LXGW WenKai", "KaiTi", serif',
  inherit: 'inherit',
};

const DEFAULT_SETTINGS = {
  enabled: true,
  activeThemeId: 'builtin-day',
  layoutMode: 'flow',       // 'flow' | 'card'
  headerMode: 'all',        // 'all' | 'first' | 'none'
  hideAvatars: false,
  fontPreset: 'serif',      // 'serif' | 'sans' | 'kaiti' | 'inherit' | 'custom'
  customFont: '',
  fontSize: 15,
  lineHeight: 1.9,
  letterSpacing: 0.03,
  paraGap: 12,
  padX: 16,
  colorOverrides: {},       // { bg, text, muted, accent, quoteText }
};

const BUILTIN_THEMES = [
  {
    id: 'builtin-day',
    name: '内置 · 雾白书页（日）',
    group: 'builtin',
    themeMode: 'light',
    bgColor: '#F2F4F6',
    textColor: '#1A2430',
    mutedColor: '#76869A',
    accentColor: '#234B7A',
    quoteTextColor: '#14202D',
    bgDataUrl: '',
    titleDataUrl: '',
    hlDataUrl: '',
    extraCss: '',
    sizeBytes: 0,
  },
  {
    id: 'builtin-night',
    name: '内置 · 深夜书页（夜）',
    group: 'builtin',
    themeMode: 'dark',
    bgColor: '#0D1520',
    textColor: '#D8E1EB',
    mutedColor: '#7E93AA',
    accentColor: '#7DA4D0',
    quoteTextColor: '#E8F0F8',
    bgDataUrl: '',
    titleDataUrl: '',
    hlDataUrl: '',
    extraCss: '',
    sizeBytes: 0,
  },
];

let cachedThemes = [];
let isInitialized = false;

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
      ctx.extensionSettings[EXT_ID] = { ...DEFAULT_SETTINGS, colorOverrides: {} };
    } else {
      ctx.extensionSettings[EXT_ID] = {
        ...DEFAULT_SETTINGS,
        ...ctx.extensionSettings[EXT_ID],
        colorOverrides: { ...(ctx.extensionSettings[EXT_ID].colorOverrides || {}) },
      };
    }
    return ctx.extensionSettings[EXT_ID];
  }
  return { ...DEFAULT_SETTINGS, colorOverrides: {} };
}

function saveSettings() {
  const ctx = getContextSafe();
  ctx?.saveSettingsDebounced?.();
}

/* ==================== IndexedDB 独立主题仓库 ==================== */

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAllThemes() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const req = tx.objectStore(DB_STORE).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result || []); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function dbPutTheme(record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(record);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function dbDeleteTheme(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function refreshThemeList() {
  try {
    const saved = await dbGetAllThemes();
    cachedThemes = [...BUILTIN_THEMES, ...saved];
  } catch (err) {
    console.warn(`[${EXT_ID}] IndexedDB 读取失败，退回内置主题:`, err);
    cachedThemes = [...BUILTIN_THEMES];
  }
  return cachedThemes;
}

/* ==================== 颜色与图片轻量压缩工具 ==================== */

function normalizeHexColor(hex, fallback) {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 8) return `#${clean.slice(2)}`;
  if (clean.length === 6 || clean.length === 3) return `#${clean}`;
  return fallback;
}

function hexToRgba(hex, alpha) {
  const norm = normalizeHexColor(hex, '#234B7A').replace('#', '');
  const full = norm.length === 3 ? norm.split('').map(c => c + c).join('') : norm;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function estimateBytes(theme) {
  return (theme.bgDataUrl?.length || 0)
    + (theme.titleDataUrl?.length || 0)
    + (theme.hlDataUrl?.length || 0)
    + (theme.extraCss?.length || 0);
}

async function compressFileToDataUrl(file, maxWidth, mime, quality, fillHex = null) {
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

/* ==================== 通用 .json 主题包导入与导出 ==================== */

async function importJsonThemePack(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const rawList = Array.isArray(parsed?.themes)
    ? parsed.themes
    : (Array.isArray(parsed) ? parsed : [parsed]);

  const packGroup = parsed?.packName || file.name.replace(/\.json$/i, '');
  const imported = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const isDark = item.themeMode === 'dark';
    const record = {
      id: item.id && !String(item.id).startsWith('builtin-')
        ? String(item.id)
        : `crt-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: String(item.name || `${packGroup} #${i + 1}`),
      group: String(item.group || packGroup),
      themeMode: isDark ? 'dark' : 'light',
      bgColor: normalizeHexColor(item.bgColor, isDark ? '#0D1520' : '#F2F4F6'),
      textColor: normalizeHexColor(item.textColor, isDark ? '#D8E1EB' : '#1A2430'),
      mutedColor: normalizeHexColor(item.mutedColor, isDark ? '#7E93AA' : '#76869A'),
      accentColor: normalizeHexColor(item.accentColor, isDark ? '#7DA4D0' : '#234B7A'),
      quoteTextColor: normalizeHexColor(item.quoteTextColor, isDark ? '#E8F0F8' : '#14202D'),
      bgDataUrl: typeof item.bgDataUrl === 'string' ? item.bgDataUrl : '',
      titleDataUrl: typeof item.titleDataUrl === 'string' ? item.titleDataUrl : '',
      hlDataUrl: typeof item.hlDataUrl === 'string' ? item.hlDataUrl : '',
      extraCss: typeof item.extraCss === 'string' ? item.extraCss : '',
      importedAt: Date.now(),
    };
    record.sizeBytes = estimateBytes(record);
    await dbPutTheme(record);
    imported.push(record);
  }
  return imported;
}

function exportCurrentThemeJson(theme, settings) {
  const ov = settings.colorOverrides || {};
  const payload = {
    schema: 'chat-reader-theme-pack/v1',
    packName: theme.name,
    themes: [
      {
        name: theme.name,
        group: theme.group === 'builtin' ? 'custom' : theme.group,
        themeMode: theme.themeMode,
        bgColor: ov.bg || theme.bgColor,
        textColor: ov.text || theme.textColor,
        mutedColor: ov.muted || theme.mutedColor,
        accentColor: ov.accent || theme.accentColor,
        quoteTextColor: ov.quoteText || theme.quoteTextColor,
        bgDataUrl: theme.bgDataUrl || '',
        titleDataUrl: theme.titleDataUrl || '',
        hlDataUrl: theme.hlDataUrl || '',
        extraCss: theme.extraCss || '',
      },
    ],
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${theme.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ==================== 样式应用与清理 ==================== */

function makeArcSvgDataUri(isDark, accentHex, mutedHex, bgHex) {
  const a = encodeURIComponent(accentHex);
  const m = encodeURIComponent(mutedHex);
  const b = encodeURIComponent(bgHex);
  const op = isDark ? '0.46' : '0.42';
  return `data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%20176%2018%27%20overflow%3D%27visible%27%3E%3Cpath%20d%3D%27M%2088%206.5%20Q%20121%206.5%20155%2015.5%27%20fill%3D%27none%27%20stroke%3D%27${m}%27%20stroke-opacity%3D%27${op}%27%20stroke-width%3D%270.8%27%20stroke-linecap%3D%27round%27%2F%3E%3Cpath%20d%3D%27M%2021%2015.5%20Q%2054%206.5%2088%206.5%27%20fill%3D%27none%27%20stroke%3D%27${a}%27%20stroke-width%3D%271.1%27%20stroke-linecap%3D%27round%27%2F%3E%3Ccircle%20cx%3D%2788%27%20cy%3D%276.5%27%20r%3D%272.6%27%20fill%3D%27${b}%27%20stroke%3D%27${a}%27%20stroke-width%3D%271.0%27%2F%3E%3C%2Fsvg%3E`;
}

function clearAppliedClasses() {
  const cl = document.body?.classList;
  if (!cl) return;
  cl.remove(
    'rrt-active',
    'rrt-layout-flow',
    'rrt-layout-card',
    'rrt-header-all',
    'rrt-header-first',
    'rrt-header-none',
    'rrt-has-title',
    'rrt-hide-avatars',
  );
}

function getActiveTheme() {
  const s = getSettings();
  return cachedThemes.find(t => t.id === s.activeThemeId) || cachedThemes[0] || BUILTIN_THEMES[0];
}

function applyCurrentTheme() {
  const s = getSettings();
  clearAppliedClasses();

  let styleEl = document.getElementById(STYLE_EL_ID);
  let extraEl = document.getElementById(EXTRA_STYLE_EL_ID);

  if (!s.enabled) {
    if (styleEl) styleEl.textContent = '';
    if (extraEl) extraEl.textContent = '';
    return;
  }

  const theme = getActiveTheme();
  const isDark = theme.themeMode === 'dark';
  const ov = s.colorOverrides || {};

  const bg = ov.bg || theme.bgColor;
  const text = ov.text || theme.textColor;
  const muted = ov.muted || theme.mutedColor;
  const accent = ov.accent || theme.accentColor;
  const quoteText = ov.quoteText || theme.quoteTextColor;

  const bgImgVal = theme.bgDataUrl ? `url("${theme.bgDataUrl}")` : 'none';
  const hasTitle = Boolean(theme.titleDataUrl);
  const titleImgVal = hasTitle ? `url("${theme.titleDataUrl}")` : 'none';
  const hasHl = Boolean(theme.hlDataUrl);
  const hlImgVal = hasHl ? `url("${theme.hlDataUrl}")` : 'none';
  const quoteFallbackBg = hasHl ? 'transparent' : hexToRgba(accent, isDark ? 0.18 : 0.12);
  const quoteRadius = hasHl ? '0px' : '5px';

  const arcUri = makeArcSvgDataUri(isDark, accent, muted, bg);
  const fontFamily = s.fontPreset === 'custom' && s.customFont.trim()
    ? s.customFont.trim()
    : (FONT_PRESETS[s.fontPreset] || FONT_PRESETS.serif);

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
    body.rrt-active {
      --rrt-bg: ${bg};
      --rrt-text: ${text};
      --rrt-muted: ${muted};
      --rrt-accent: ${accent};
      --rrt-quote-text: ${quoteText};
      --rrt-user-bg: ${hexToRgba(accent, isDark ? 0.10 : 0.06)};
      --rrt-card-bg: ${isDark ? 'rgba(16, 26, 40, 0.74)' : 'rgba(255, 255, 255, 0.74)'};
      --rrt-border: ${hexToRgba(muted, isDark ? 0.30 : 0.24)};
      --rrt-reason-bg: ${hexToRgba(accent, isDark ? 0.10 : 0.06)};
      --rrt-reason-body: ${isDark ? 'rgba(10, 18, 29, 0.62)' : 'rgba(255, 255, 255, 0.58)'};
      --rrt-btn-bg: ${isDark ? 'rgba(13, 21, 32, 0.65)' : 'rgba(255, 255, 255, 0.65)'};
      --rrt-edit-bg: ${isDark ? 'rgba(16, 26, 40, 0.94)' : 'rgba(255, 255, 255, 0.92)'};
      --rrt-bg-img: ${bgImgVal};
      --rrt-title-img: ${titleImgVal};
      --rrt-hl-img: ${hlImgVal};
      --rrt-quote-fallback-bg: ${quoteFallbackBg};
      --rrt-quote-radius: ${quoteRadius};
      --rrt-arc-img: url("${arcUri}");
      --rrt-font-family: ${fontFamily};
      --rrt-font-size: ${Number(s.fontSize) || 15}px;
      --rrt-line-height: ${Number(s.lineHeight) || 1.9};
      --rrt-letter-spacing: ${Number(s.letterSpacing) || 0}em;
      --rrt-para-gap: ${Number(s.paraGap) || 12}px;
      --rrt-pad-x: ${Number(s.padX) || 16}px;
    }
  `;

  // 每套通用主题包可附带专属聊天区扩展 CSS
  extraEl.textContent = theme.extraCss || '';

  document.body.classList.add(
    'rrt-active',
    s.layoutMode === 'card' ? 'rrt-layout-card' : 'rrt-layout-flow',
    s.headerMode === 'first' ? 'rrt-header-first' : (s.headerMode === 'none' ? 'rrt-header-none' : 'rrt-header-all'),
  );
  if (hasTitle) document.body.classList.add('rrt-has-title');
  if (s.hideAvatars) document.body.classList.add('rrt-hide-avatars');
}

/* ==================== 扩展菜单设置面板 ==================== */

function renderThemeSelectOptions(selectEl, statusEl) {
  const s = getSettings();
  selectEl.innerHTML = '';
  for (const t of cachedThemes) {
    const opt = document.createElement('option');
    opt.value = t.id;
    const modeTag = t.themeMode === 'dark' ? '🌙' : '☀️';
    opt.textContent = `${modeTag} ${t.name}`;
    if (t.id === s.activeThemeId) opt.selected = true;
    selectEl.appendChild(opt);
  }
  const imported = cachedThemes.filter(t => t.group !== 'builtin');
  const totalKb = Math.round(imported.reduce((acc, t) => acc + (t.sizeBytes || 0), 0) / 1024);
  statusEl.textContent = imported.length
    ? `主题库已存 ${imported.length} 套自定义主题（约 ${totalKb} KB，仅加载当前选中项）`
    : '点「📥 导入主题包 .json」即可添加任意定制好的聊天主题，也可以直接换图自建。';
}

function syncColorInputs(root) {
  const s = getSettings();
  const theme = getActiveTheme();
  const ov = s.colorOverrides || {};
  root.querySelector('#rrt_col_bg').value = ov.bg || theme.bgColor;
  root.querySelector('#rrt_col_text').value = ov.text || theme.textColor;
  root.querySelector('#rrt_col_muted').value = ov.muted || theme.mutedColor;
  root.querySelector('#rrt_col_accent').value = ov.accent || theme.accentColor;
  root.querySelector('#rrt_col_quote').value = ov.quoteText || theme.quoteTextColor;
}

async function ensureEditableCopy(theme) {
  if (theme.group !== 'builtin') return theme;
  const copy = {
    ...theme,
    id: `crt-custom-${Date.now()}`,
    name: `${theme.name} (自定义)`,
    group: 'custom',
    importedAt: Date.now(),
  };
  await dbPutTheme(copy);
  await refreshThemeList();
  getSettings().activeThemeId = copy.id;
  saveSettings();
  return copy;
}

function mountSettingsPanel() {
  const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
  if (!container || document.getElementById(PANEL_ID)) return;

  const s = getSettings();
  const wrap = document.createElement('div');
  wrap.id = PANEL_ID;
  wrap.className = 'inline-drawer';
  wrap.innerHTML = `
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>聊天阅读美化切换器</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <div class="rrt-box">
        <label class="checkbox_label">
          <input id="rrt_enabled" type="checkbox" ${s.enabled ? 'checked' : ''} />
          <span>启用聊天区阅读美化（关闭即恢复原酒馆主题）</span>
        </label>

        <div class="rrt-group">
          <div class="rrt-group-title">主题库（通用 .json 主题包，支持多套切换）</div>
          <select id="rrt_theme_select" class="text_pole"></select>
          <div class="rrt-row">
            <button id="rrt_toggle_daynight" type="button" class="menu_button">☀️/🌙 切日夜</button>
            <button id="rrt_import_btn" type="button" class="menu_button">📥 导入主题包</button>
            <button id="rrt_export_btn" type="button" class="menu_button">📤 导出当前</button>
            <button id="rrt_delete_btn" type="button" class="menu_button">🗑 删除</button>
            <input id="rrt_file_input" type="file" accept=".json,application/json" multiple style="display:none;" />
          </div>
          <div id="rrt_status" class="rrt-status"></div>
        </div>

        <div class="rrt-group">
          <div class="rrt-group-title">快速换图（自动压缩，不卡顿）</div>
          <div class="rrt-row">
            <button id="rrt_pick_bg" type="button" class="menu_button">🖼 换聊天背景图</button>
            <button id="rrt_clear_bg" type="button" class="menu_button">清背景</button>
            <button id="rrt_pick_title" type="button" class="menu_button">🎀 换卷首装饰图</button>
            <button id="rrt_clear_title" type="button" class="menu_button">清装饰</button>
            <input id="rrt_bg_input" type="file" accept="image/*" style="display:none;" />
            <input id="rrt_title_input" type="file" accept="image/*" style="display:none;" />
          </div>
        </div>

        <div class="rrt-group">
          <div class="rrt-group-title">版式与装饰</div>
          <div class="rrt-row">
            <span>聊天风格</span>
            <select id="rrt_layout_mode" class="text_pole" style="width:auto;">
              <option value="flow" ${s.layoutMode === 'flow' ? 'selected' : ''}>沉浸书页流</option>
              <option value="card" ${s.layoutMode === 'card' ? 'selected' : ''}>轻卡片风格</option>
            </select>
          </div>
          <div class="rrt-row">
            <span>顶部卷首装饰</span>
            <select id="rrt_header_mode" class="text_pole" style="width:auto;">
              <option value="all" ${s.headerMode === 'all' ? 'selected' : ''}>每回合 AI 回复显示</option>
              <option value="first" ${s.headerMode === 'first' ? 'selected' : ''}>仅第 0 楼开场白显示</option>
              <option value="none" ${s.headerMode === 'none' ? 'selected' : ''}>隐藏装饰图</option>
            </select>
          </div>
          <label class="checkbox_label">
            <input id="rrt_hide_avatars" type="checkbox" ${s.hideAvatars ? 'checked' : ''} />
            <span>隐藏聊天头像（纯阅读器模式）</span>
          </label>
        </div>

        <div class="rrt-group">
          <div class="rrt-group-title">字体与间距</div>
          <div class="rrt-row">
            <span>正文字体</span>
            <select id="rrt_font_preset" class="text_pole" style="width:auto;">
              <option value="serif" ${s.fontPreset === 'serif' ? 'selected' : ''}>宋体 / 衬线（书页感）</option>
              <option value="sans" ${s.fontPreset === 'sans' ? 'selected' : ''}>黑体 / 无衬线</option>
              <option value="kaiti" ${s.fontPreset === 'kaiti' ? 'selected' : ''}>楷体 / 霞鹜文楷</option>
              <option value="inherit" ${s.fontPreset === 'inherit' ? 'selected' : ''}>跟随原酒馆字体</option>
              <option value="custom" ${s.fontPreset === 'custom' ? 'selected' : ''}>自定义字体名</option>
            </select>
          </div>
          <input id="rrt_custom_font" type="text" class="text_pole" placeholder="输入字体名，如 LXGW WenKai" value="${s.customFont || ''}" style="display:${s.fontPreset === 'custom' ? 'block' : 'none'};" />

          <div class="rrt-slider-row">
            <div class="rrt-slider-head"><span>字号</span><span id="rrt_val_size">${s.fontSize}px</span></div>
            <input id="rrt_font_size" type="range" min="12" max="22" step="0.5" value="${s.fontSize}" />
          </div>
          <div class="rrt-slider-row">
            <div class="rrt-slider-head"><span>行距</span><span id="rrt_val_lh">${s.lineHeight}</span></div>
            <input id="rrt_line_height" type="range" min="1.4" max="2.4" step="0.05" value="${s.lineHeight}" />
          </div>
          <div class="rrt-slider-row">
            <div class="rrt-slider-head"><span>字距</span><span id="rrt_val_ls">${s.letterSpacing}em</span></div>
            <input id="rrt_letter_spacing" type="range" min="0" max="0.15" step="0.01" value="${s.letterSpacing}" />
          </div>
          <div class="rrt-slider-row">
            <div class="rrt-slider-head"><span>段落间距</span><span id="rrt_val_pg">${s.paraGap}px</span></div>
            <input id="rrt_para_gap" type="range" min="4" max="28" step="1" value="${s.paraGap}" />
          </div>
          <div class="rrt-slider-row">
            <div class="rrt-slider-head"><span>左右边距</span><span id="rrt_val_px">${s.padX}px</span></div>
            <input id="rrt_pad_x" type="range" min="6" max="36" step="2" value="${s.padX}" />
          </div>
        </div>

        <div class="rrt-group">
          <div class="rrt-row">
            <span class="rrt-group-title">颜色微调</span>
            <button id="rrt_reset_colors" type="button" class="menu_button">恢复主题原色</button>
          </div>
          <div class="rrt-colors">
            <label class="rrt-color-item"><span>底色</span><input id="rrt_col_bg" type="color" /></label>
            <label class="rrt-color-item"><span>正文</span><input id="rrt_col_text" type="color" /></label>
            <label class="rrt-color-item"><span>辅助</span><input id="rrt_col_muted" type="color" /></label>
            <label class="rrt-color-item"><span>强调</span><input id="rrt_col_accent" type="color" /></label>
            <label class="rrt-color-item"><span>引号</span><input id="rrt_col_quote" type="color" /></label>
          </div>
        </div>
      </div>
    </div>
  `;

  container.appendChild(wrap);

  const selectEl = wrap.querySelector('#rrt_theme_select');
  const statusEl = wrap.querySelector('#rrt_status');
  const fileInput = wrap.querySelector('#rrt_file_input');
  const bgInput = wrap.querySelector('#rrt_bg_input');
  const titleInput = wrap.querySelector('#rrt_title_input');

  renderThemeSelectOptions(selectEl, statusEl);
  syncColorInputs(wrap);

  wrap.querySelector('#rrt_enabled').addEventListener('change', (e) => {
    getSettings().enabled = e.target.checked;
    saveSettings();
    applyCurrentTheme();
  });

  selectEl.addEventListener('change', (e) => {
    const st = getSettings();
    st.activeThemeId = e.target.value;
    st.colorOverrides = {};
    saveSettings();
    syncColorInputs(wrap);
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_toggle_daynight').addEventListener('click', () => {
    const st = getSettings();
    const cur = getActiveTheme();
    const wantMode = cur.themeMode === 'dark' ? 'light' : 'dark';
    const pair = cachedThemes.find(t => t.group === cur.group && t.themeMode === wantMode)
      || cachedThemes.find(t => t.themeMode === wantMode);
    if (pair) {
      st.activeThemeId = pair.id;
      st.colorOverrides = {};
      saveSettings();
      renderThemeSelectOptions(selectEl, statusEl);
      syncColorInputs(wrap);
      applyCurrentTheme();
    }
  });

  wrap.querySelector('#rrt_import_btn').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    statusEl.textContent = '正在导入主题包...';
    try {
      let lastImported = null;
      let count = 0;
      for (const f of files) {
        const list = await importJsonThemePack(f);
        count += list.length;
        if (list.length) lastImported = list[0];
      }
      await refreshThemeList();
      if (lastImported) {
        const st = getSettings();
        st.activeThemeId = lastImported.id;
        st.colorOverrides = {};
        saveSettings();
      }
      renderThemeSelectOptions(selectEl, statusEl);
      syncColorInputs(wrap);
      applyCurrentTheme();
      statusEl.textContent = `导入成功！新增 ${count} 套聊天主题。`;
    } catch (err) {
      console.error(`[${EXT_ID}] 导入失败:`, err);
      statusEl.textContent = `导入失败：请确认选择的是通用主题包 .json（${err?.message || err}）`;
    } finally {
      fileInput.value = '';
    }
  });

  wrap.querySelector('#rrt_export_btn').addEventListener('click', () => {
    exportCurrentThemeJson(getActiveTheme(), getSettings());
  });

  wrap.querySelector('#rrt_delete_btn').addEventListener('click', async () => {
    const st = getSettings();
    const cur = getActiveTheme();
    if (!cur || cur.group === 'builtin') {
      statusEl.textContent = '内置默认主题不能删除，只能删除自己导入或自建的主题。';
      return;
    }
    await dbDeleteTheme(cur.id);
    await refreshThemeList();
    st.activeThemeId = cachedThemes[0]?.id || 'builtin-day';
    st.colorOverrides = {};
    saveSettings();
    renderThemeSelectOptions(selectEl, statusEl);
    syncColorInputs(wrap);
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_pick_bg').addEventListener('click', () => bgInput.click());
  bgInput.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const target = await ensureEditableCopy(getActiveTheme());
      target.bgDataUrl = await compressFileToDataUrl(f, 540, 'image/jpeg', 0.82, target.bgColor);
      target.sizeBytes = estimateBytes(target);
      await dbPutTheme(target);
      await refreshThemeList();
      renderThemeSelectOptions(selectEl, statusEl);
      applyCurrentTheme();
    } finally {
      bgInput.value = '';
    }
  });

  wrap.querySelector('#rrt_clear_bg').addEventListener('click', async () => {
    const cur = getActiveTheme();
    if (cur.group === 'builtin') return;
    cur.bgDataUrl = '';
    cur.sizeBytes = estimateBytes(cur);
    await dbPutTheme(cur);
    await refreshThemeList();
    renderThemeSelectOptions(selectEl, statusEl);
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_pick_title').addEventListener('click', () => titleInput.click());
  titleInput.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const target = await ensureEditableCopy(getActiveTheme());
      target.titleDataUrl = await compressFileToDataUrl(f, 480, 'image/jpeg', 0.84, target.bgColor);
      target.sizeBytes = estimateBytes(target);
      await dbPutTheme(target);
      await refreshThemeList();
      renderThemeSelectOptions(selectEl, statusEl);
      applyCurrentTheme();
    } finally {
      titleInput.value = '';
    }
  });

  wrap.querySelector('#rrt_clear_title').addEventListener('click', async () => {
    const cur = getActiveTheme();
    if (cur.group === 'builtin') return;
    cur.titleDataUrl = '';
    cur.sizeBytes = estimateBytes(cur);
    await dbPutTheme(cur);
    await refreshThemeList();
    renderThemeSelectOptions(selectEl, statusEl);
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_layout_mode').addEventListener('change', (e) => {
    getSettings().layoutMode = e.target.value;
    saveSettings();
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_header_mode').addEventListener('change', (e) => {
    getSettings().headerMode = e.target.value;
    saveSettings();
    applyCurrentTheme();
  });

  wrap.querySelector('#rrt_hide_avatars').addEventListener('change', (e) => {
    getSettings().hideAvatars = e.target.checked;
    saveSettings();
    applyCurrentTheme();
  });

  const customFontInput = wrap.querySelector('#rrt_custom_font');
  wrap.querySelector('#rrt_font_preset').addEventListener('change', (e) => {
    getSettings().fontPreset = e.target.value;
    customFontInput.style.display = e.target.value === 'custom' ? 'block' : 'none';
    saveSettings();
    applyCurrentTheme();
  });
  customFontInput.addEventListener('input', (e) => {
    getSettings().customFont = e.target.value;
    saveSettings();
    applyCurrentTheme();
  });

  const bindSlider = (id, key, valId, suffix) => {
    const el = wrap.querySelector(id);
    const valEl = wrap.querySelector(valId);
    el.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      getSettings()[key] = v;
      valEl.textContent = `${v}${suffix}`;
      saveSettings();
      applyCurrentTheme();
    });
  };
  bindSlider('#rrt_font_size', 'fontSize', '#rrt_val_size', 'px');
  bindSlider('#rrt_line_height', 'lineHeight', '#rrt_val_lh', '');
  bindSlider('#rrt_letter_spacing', 'letterSpacing', '#rrt_val_ls', 'em');
  bindSlider('#rrt_para_gap', 'paraGap', '#rrt_val_pg', 'px');
  bindSlider('#rrt_pad_x', 'padX', '#rrt_val_px', 'px');

  const bindColor = (id, key) => {
    wrap.querySelector(id).addEventListener('input', (e) => {
      const st = getSettings();
      st.colorOverrides = { ...(st.colorOverrides || {}), [key]: e.target.value };
      saveSettings();
      applyCurrentTheme();
    });
  };
  bindColor('#rrt_col_bg', 'bg');
  bindColor('#rrt_col_text', 'text');
  bindColor('#rrt_col_muted', 'muted');
  bindColor('#rrt_col_accent', 'accent');
  bindColor('#rrt_col_quote', 'quoteText');

  wrap.querySelector('#rrt_reset_colors').addEventListener('click', () => {
    getSettings().colorOverrides = {};
    saveSettings();
    syncColorInputs(wrap);
    applyCurrentTheme();
  });
}

/* ==================== 启动与生命周期清理 ==================== */

async function initExtension() {
  if (isInitialized) return;
  isInitialized = true;
  await refreshThemeList();
  mountSettingsPanel();
  applyCurrentTheme();
}

export function onDisable() {
  clearAppliedClasses();
  const styleEl = document.getElementById(STYLE_EL_ID);
  if (styleEl) styleEl.remove();
  const extraEl = document.getElementById(EXTRA_STYLE_EL_ID);
  if (extraEl) extraEl.remove();
}

export function onClean() {
  onDisable();
  const panel = document.getElementById(PANEL_ID);
  if (panel) panel.remove();
  isInitialized = false;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initExtension(); }, { once: true });
  } else {
    initExtension();
  }
}
