// Telegram Mini App shell: game library, player screen and keypad.
import { Emulator, inspectGame, RmsStore, KEY, loadRuntime } from './emulator.js';
import { AudioEngine } from './audio.js';
import { saves, requestPersistence } from './storage.js';

const $ = (s) => document.querySelector(s);
const TG = window.Telegram && window.Telegram.WebApp;
const tg = TG && TG.platform && TG.platform !== 'unknown' ? TG : null;

const SIZES = [[128, 128], [128, 160], [176, 208], [176, 220], [208, 208], [240, 320], [320, 240], [352, 416], [360, 640], [640, 360]];

const settings = Object.assign({ sound: true, haptics: true, keypad: 'hidden', touch: 'auto' }, JSON.parse(localStorage.getItem('j2me-settings') || '{}'));
const saveSettings = () => localStorage.setItem('j2me-settings', JSON.stringify(settings));
// once: switch everyone to the screen-only layout now that touch gestures exist (the keypad stays in ⋮ → Klaviatura)
if (!settings.kpTouch) { settings.kpTouch = true; settings.keypad = 'hidden'; saveSettings(); }

const audio = new AudioEngine();
audio.setMuted(!settings.sound);

let emu = null;
let currentGame = null;

// ------------------------------------------------------------------ Telegram
function tgCall(fn) { try { fn(); } catch (e) { /* unsupported in this client */ } }
if (tg) {
  tgCall(() => tg.ready());
  tgCall(() => tg.expand());
  if (tg.isVersionAtLeast && tg.isVersionAtLeast('7.7')) tgCall(() => tg.disableVerticalSwipes());
  if (tg.isVersionAtLeast && tg.isVersionAtLeast('6.1')) {
    tgCall(() => tg.setHeaderColor('#101216'));
    tgCall(() => tg.setBackgroundColor('#101216'));
  }
  if (tg.isVersionAtLeast && tg.isVersionAtLeast('7.10')) tgCall(() => tg.setBottomBarColor('#101216'));
  tgCall(() => tg.BackButton.onClick(() => { if (!$('#sheet').hidden) closeSheet(); else if (emu) exitGame(); }));
  tgCall(() => tg.onEvent('deactivated', () => emu && emu.pause()));
  tgCall(() => tg.onEvent('activated', () => emu && emu.resume()));
}

function haptic(kind) {
  if (!settings.haptics) return;
  if (tg && tg.HapticFeedback && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1')) tgCall(() => tg.HapticFeedback.impactOccurred(kind || 'light'));
}

function confirmDialog(msg) {
  return new Promise(res => {
    if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.2')) tgCall(() => tg.showConfirm(msg, ok => res(!!ok)));
    else res(window.confirm(msg));
  });
}

// ---------------------------------------------------------------------- UI
let toastTimer = null;
function toast(msg, error) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', !!error);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, error ? 4500 : 2500);
}

function openSheet(title, build) {
  $('#sheet-title').textContent = title;
  const c = $('#sheet-content');
  c.innerHTML = '';
  build(c);
  $('#sheet').hidden = false;
  if (tg) tgCall(() => tg.BackButton.show());
  if (emu) emu.releaseAllKeys();
}
function closeSheet() {
  $('#sheet').hidden = true;
  if (tg && !emu) tgCall(() => tg.BackButton.hide());
}
$('.sheet-backdrop').addEventListener('click', closeSheet);

function sheetItem(parent, label, onClick, opts = {}) {
  const b = document.createElement('button');
  b.className = 'sheet-item' + (opts.danger ? ' danger' : '') + (opts.sel ? ' sel' : '');
  const s = document.createElement('span');
  s.textContent = label;
  b.appendChild(s);
  if (opts.note) { const n = document.createElement('small'); n.textContent = opts.note; b.appendChild(n); }
  b.addEventListener('click', () => { closeSheet(); onClick(); });
  parent.appendChild(b);
  return b;
}

// ------------------------------------------------------------------ library
// The game list comes from the server (public/games/catalog.json, built from the .jar files the
// admin puts in public/games/), so only the admin adds games and the list never lives on the device.
let catalog = [];
const jarCache = new Map();

const prefs = (() => { try { return JSON.parse(localStorage.getItem('j2me-prefs') || '{}'); } catch (e) { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('j2me-prefs', JSON.stringify(prefs)); } catch (e) { /* ignore */ } };
const prefOf = (g) => prefs[g.id] || (prefs[g.id] = {});
const sizeOf = (g) => { const p = prefs[g.id]; return p && p.w ? [p.w, p.h] : [g.width, g.height]; };

// The server (server/index.js) lists the games added through the bot plus the files in public/games/;
// on plain static hosting only public/games/catalog.json exists.
async function loadCatalog() {
  try {
    const r = await fetch('api/catalog', { cache: 'no-cache' });
    if (r.ok && /json/.test(r.headers.get('content-type') || '')) {
      const j = await r.json();
      if (Array.isArray(j.games)) { catalog = j.games; return; }
    }
  } catch (e) { /* no server: fall back to the static list */ }
  const r = await fetch('games/catalog.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  catalog = (Array.isArray(j.games) ? j.games : []).map(g => ({ ...g,
    url: `games/${encodeURIComponent(g.file)}?v=${encodeURIComponent(g.v || '')}`,
    jadUrl: g.jad ? `games/${encodeURIComponent(g.jad)}?v=${encodeURIComponent(g.v || '')}` : null,
    icon: g.icon ? `games/${g.icon}` : null }));
}

// Telegram sign-in data, sent with requests the server only answers for Telegram users.
const initData = () => (tg && tg.initData) || '';
const authHeaders = () => (initData() ? { 'X-Telegram-Init-Data': initData() } : {});

function renderLibrary() {
  const box = $('#games');
  box.innerHTML = '';
  const q = ($('#search').value || '').trim().toLowerCase();
  $('#search-wrap').hidden = catalog.length < 8;
  const list = catalog.filter(g => !q || g.name.toLowerCase().includes(q) || (g.vendor || '').toLowerCase().includes(q));
  $('#empty').hidden = catalog.length > 0;
  $('#no-match').hidden = !(catalog.length && !list.length);
  for (const g of list) {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    const icon = document.createElement('div');
    icon.className = 'icon';
    if (g.icon) icon.style.backgroundImage = `url("${encodeURI(g.icon)}")`; else icon.textContent = '🎮';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = g.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const [w, h] = sizeOf(g);
    meta.textContent = [g.vendor, `${w}×${h}`].filter(Boolean).join(' · ');
    const more = document.createElement('button');
    more.className = 'more';
    more.textContent = '⋯';
    more.setAttribute('aria-label', 'Sozlamalar');
    more.addEventListener('click', (e) => { e.stopPropagation(); gameMenu(g); });
    card.append(icon, name, meta, more);
    card.addEventListener('click', () => launch(g.id));
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') launch(g.id); });
    box.appendChild(card);
  }
}
$('#search').addEventListener('input', renderLibrary);

async function showLibrary() {
  $('#lib-error').hidden = true;
  $('#lib-loading').hidden = catalog.length > 0;
  try {
    await loadCatalog();
  } catch (e) {
    console.error(e);
    if (!catalog.length) { $('#lib-error').hidden = false; $('#lib-loading').hidden = true; return; }
  }
  $('#lib-loading').hidden = true;
  renderLibrary();
}
$('#retry').addEventListener('click', showLibrary);

function gameMenu(g) {
  const [w, h] = sizeOf(g);
  openSheet(g.name, (c) => {
    sheetItem(c, 'O\'ynash', () => launch(g.id));
    sheetItem(c, 'Ekran o\'lchami', () => sizeMenu(g, false), { note: `${w}×${h}` });
    sheetItem(c, 'Saqlanishlarni o\'chirish', async () => {
      if (await confirmDialog('Bu o\'yinning saqlangan natijalari o\'chirilsinmi?')) { await saves.delete(g.id); toast('Saqlanishlar o\'chirildi'); }
    }, { danger: true });
  });
}

function sizeMenu(g, restart) {
  const [cw, ch] = sizeOf(g);
  openSheet('Ekran o\'lchami', (c) => {
    const list = SIZES.some(([w, h]) => w === g.width && h === g.height) ? SIZES : [[g.width, g.height], ...SIZES];
    for (const [w, h] of list) {
      const note = w === g.width && h === g.height ? 'Asl o\'lcham' : w === 128 && h === 128 ? 'Series 40 (eski)' : w === 176 && h === 208 ? 'Series 60' : w === 240 && h === 320 ? 'Ko\'p o\'yinlar uchun' : '';
      sheetItem(c, `${w} × ${h}`, () => {
        const p = prefOf(g);
        if (w === g.width && h === g.height) { delete p.w; delete p.h; } else { p.w = w; p.h = h; }
        savePrefs();
        if (restart) launch(g.id); else renderLibrary();
      }, { sel: cw === w && ch === h, note });
    }
  });
}

// Downloads the game's files, showing progress on the loading screen.
// Game files are also kept on the device (Cache Storage), keyed by their versioned URL, so a game
// opens instantly the second time. Access is still checked when the app starts (channel gate).
const FILE_CACHE = 'j2me-games-v1';
async function cachedFiles(g) {
  try {
    if (typeof caches === 'undefined') return null;
    const c = await caches.open(FILE_CACHE);
    const jr = await c.match(g.url);
    if (!jr) return null;
    const jdr = g.jadUrl ? await c.match(g.jadUrl) : null;
    return { jar: await jr.arrayBuffer(), jad: jdr ? await jdr.text() : null };
  } catch (e) { return null; }
}
async function storeFiles(g, res) {
  try {
    if (typeof caches === 'undefined') return;
    const c = await caches.open(FILE_CACHE);
    const keep = [g.url, g.jadUrl].filter(Boolean).map(u => new URL(u, location.href));
    // drop older versions of this game's files (same path, other ?v=)
    for (const req of await c.keys()) {
      const u = new URL(req.url);
      if (keep.some(k => k.pathname === u.pathname && k.search !== u.search)) await c.delete(req);
    }
    await c.put(g.url, new Response(res.jar, { headers: { 'Content-Type': 'application/java-archive' } }));
    if (res.jad != null && g.jadUrl) await c.put(g.jadUrl, new Response(res.jad));
  } catch (e) { /* quota or private mode: just skip */ }
}

async function fetchGame(g) {
  const key = g.id + '@' + g.v;
  if (jarCache.has(key)) return jarCache.get(key);
  const hit = await cachedFiles(g);
  if (hit) { jarCache.clear(); jarCache.set(key, hit); return hit; }
  // the .jad (if any) comes in parallel with the .jar
  const jadP = g.jadUrl ? fetch(g.jadUrl, { headers: authHeaders() }).then(r => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null);
  const r = await fetch(g.url, { headers: authHeaders() });
  if (!r.ok) {
    let j = null;
    try { j = await r.json(); } catch (e) { /* not json */ }
    const err = new Error((j && j.message) || `O'yin fayli yuklanmadi (HTTP ${r.status})`);
    // access problems are not emulator errors: show the channel list, or just say where to open the game
    if (j && j.error === 'subscribe') { const me = await checkAccess(true); showGate(me && me.missing); err.handled = true; }
    else if (j && j.error === 'telegram') err.access = true;
    throw err;
  }
  const total = +r.headers.get('content-length') || g.size || 0;
  let buf;
  if (r.body && total) {
    const reader = r.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      $('#loading-text').textContent = `Yuklanmoqda… ${Math.min(100, Math.round(got * 100 / total))}%`;
    }
    const u = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { u.set(p, o); o += p.length; }
    buf = u.buffer;
  } else buf = await r.arrayBuffer();
  const jad = await jadP;
  const res = { jar: buf, jad };
  jarCache.clear();
  jarCache.set(key, res);
  storeFiles(g, res);
  return res;
}

// ------------------------------------------------------------------- player
function showView(name) {
  $('#library').hidden = name !== 'library';
  $('#player').hidden = name !== 'player';
  $('#gate').hidden = name !== 'gate';
  if (tg) tgCall(() => (name === 'player' ? tg.BackButton.show() : tg.BackButton.hide()));
  if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.2')) tgCall(() => (name === 'player' ? tg.enableClosingConfirmation() : tg.disableClosingConfirmation()));
}

const KEYPAD_MODES = { full: 'To\'liq', compact: 'Ixcham', minimal: 'Faqat strelkalar (katta ekran)', hidden: 'Yashirilgan (faqat ekranga teginish)' };
function applyKeypadMode() {
  if (!KEYPAD_MODES[settings.keypad]) settings.keypad = 'hidden';
  const kp = $('#keypad');
  kp.hidden = settings.keypad === 'hidden';
  for (const m of ['compact', 'minimal']) kp.classList.toggle(m, settings.keypad === m);
}
const TOUCH_MODES = { auto: 'Avtomatik', gestures: 'Imo-ishoralar (surish = strelka, bosish = OK)', pointer: 'To\'g\'ridan-to\'g\'ri o\'yinga' };
function touchMenu() {
  openSheet('Ekranga teginish', (c) => {
    for (const [k, label] of Object.entries(TOUCH_MODES)) {
      sheetItem(c, label, () => { settings.touch = k; saveSettings(); }, { sel: settings.touch === k });
    }
  });
}
function keypadMenu() {
  openSheet('Klaviatura', (c) => {
    for (const [k, label] of Object.entries(KEYPAD_MODES)) {
      sheetItem(c, label, () => { settings.keypad = k; saveSettings(); applyKeypadMode(); layout(); }, { sel: settings.keypad === k });
    }
  });
}

function layout() {
  if (!emu) return;
  const area = $('#screen-area');
  const W = emu.width, H = emu.height;
  // the 9px padding of #screen-area holds the 7px bezel drawn around the screen
  const cs = getComputedStyle(area);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight), padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const sb = $('.softbar').offsetHeight + 4;
  const aw = area.clientWidth - padX, ah = area.clientHeight - padY - sb;
  let s = Math.min(aw / W, ah / H);
  // snap to a whole multiple only when that costs almost nothing, so pixels stay even
  if (s >= 1) { const f = Math.floor(s); if (f / s > 0.93) s = f; }
  s = Math.max(0.5, s);
  const c = $('#lcd');
  c.style.width = Math.floor(W * s) + 'px';
  c.style.height = Math.floor(H * s) + 'px';
  $('#lcd-frame').style.width = Math.floor(W * s) + 'px';
  $('.softbar').style.width = Math.floor(W * s) + 'px';
}
window.addEventListener('resize', layout);
if (tg) tgCall(() => tg.onEvent('viewportChanged', layout));

async function launch(id, midletIndex, temp) {
  if (emu) { emu.destroy(); emu = null; }
  const g = temp || catalog.find(x => x.id === id);
  if (!g) return;
  currentGame = g;
  audio.unlock();
  showView('player');
  applyKeypadMode();
  $('#game-title').textContent = g.name;
  $('#sk-left').textContent = '';
  $('#sk-right').textContent = '';
  $('#loading-text').textContent = 'Yuklanmoqda…';
  $('#loading').hidden = false;
  const lcdCtx = $('#lcd').getContext('2d');
  lcdCtx.clearRect(0, 0, $('#lcd').width, $('#lcd').height);
  try {
    const files = temp ? temp.files : await fetchGame(g);
    if (currentGame !== g) return;
    const info = await inspectGame(files.jar, files.jad);
    if (!info.midlets.length) throw new Error('Bu faylda J2ME o\'yini (MIDlet) topilmadi');
    if (info.midlets.length > 1 && midletIndex === undefined) {
      $('#loading').hidden = true;
      openSheet('Qaysi ilovani ishga tushirish?', (c) => info.midlets.forEach((m, i) => sheetItem(c, m.name || m.cls, () => launch(id, i, temp))));
      return;
    }
    $('#loading-text').textContent = 'Ishga tushirilmoqda…';
    const save = await saves.get(g.id);
    const rms = new RmsStore(save, (data) => saves.put(g.id, data).catch(e => console.warn('save failed', e)));
    const [w, h] = sizeOf(g);
    emu = new Emulator({
      canvas: $('#lcd'),
      overlay: $('#lcd-overlay'),
      width: w,
      height: h,
      audio,
      rms,
      onSoftKeys: (l, r) => { $('#sk-left').textContent = l; $('#sk-right').textContent = r; },
      onMenu: (labels, pick) => openSheet('Menyu', (c) => labels.forEach((lb, i) => sheetItem(c, lb, () => pick(i)))),
      onExit: () => exitGame(true),
      onError: (msg) => showError(msg),
      onVibrate: (ms) => {
        if (!settings.haptics) return;
        if (tg && tg.HapticFeedback && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1')) tgCall(() => tg.HapticFeedback.impactOccurred(ms > 200 ? 'heavy' : 'medium'));
        else if (navigator.vibrate) navigator.vibrate(Math.min(ms, 1000));
      },
      onOpenUrl: (url) => { if (/^https?:/i.test(url)) { if (tg) tgCall(() => tg.openLink(url)); else window.open(url, '_blank'); } },
    });
    layout();
    if (!settings.touchHint) { settings.touchHint = true; saveSettings(); toast('Ekranni suring — strelka, bosing — OK, pastki burchaklar — soft tugmalar. Klaviatura: ⋮ → Klaviatura'); }
    await emu.start(info, midletIndex || 0);
    if (!temp) { prefOf(g).last = Date.now(); savePrefs(); }
  } catch (e) {
    if (e && e.handled) return;
    if (e && e.access) { exitGame(); toast(e.message, true); return; }
    console.error(e);
    showError(e && e.message ? e.message : String(e));
  } finally {
    $('#loading').hidden = true;
  }
}

function showError(msg) {
  openSheet('O\'yinda xatolik', (c) => {
    const p = document.createElement('div');
    p.className = 'error-box';
    p.textContent = msg + '\n\nBu o\'yin emulyatorda hali to\'liq qo\'llab-quvvatlanmasligi mumkin. Ekran o\'lchamini o\'zgartirib ko\'ring.';
    c.appendChild(p);
    sheetItem(c, 'Jurnalni ko\'rish', showLog);
    sheetItem(c, 'Qayta boshlash', () => currentGame && launch(currentGame.id));
    sheetItem(c, 'Ekran o\'lchami', () => currentGame && sizeMenu(currentGame, true));
    sheetItem(c, 'Chiqish', () => exitGame());
  });
}

function showLog() {
  openSheet('Jurnal', (c) => {
    const pre = document.createElement('pre');
    pre.className = 'log-box';
    pre.textContent = emu && emu.logLines.length ? emu.logLines.join('\n') : '(bo\'sh)';
    c.appendChild(pre);
  });
}

function exitGame(fromGame) {
  if (emu) { emu.destroy(); emu = null; }
  closeSheet();
  showView('library');
  renderLibrary();
  if (fromGame) toast('O\'yin yopildi');
}

$('#btn-back').addEventListener('click', () => exitGame());
$('#btn-menu').addEventListener('click', () => {
  const g = currentGame;
  if (!g) return;
  openSheet(g.name, (c) => {
    sheetItem(c, 'Qayta boshlash', () => launch(g.id));
    sheetItem(c, 'Ekran o\'lchami', () => sizeMenu(g, true), { note: sizeOf(g).join('×') });
    sheetItem(c, 'Ovoz', () => { settings.sound = !settings.sound; audio.setMuted(!settings.sound); saveSettings(); }, { note: settings.sound ? 'Yoqilgan' : 'O\'chirilgan' });
    sheetItem(c, 'Tebranish', () => { settings.haptics = !settings.haptics; saveSettings(); }, { note: settings.haptics ? 'Yoqilgan' : 'O\'chirilgan' });
    sheetItem(c, 'Klaviatura', () => {
      keypadMenu();
    }, { note: KEYPAD_MODES[settings.keypad] });
    sheetItem(c, 'Ekranga teginish', touchMenu, { note: TOUCH_MODES[settings.touch] ? TOUCH_MODES[settings.touch].split(' (')[0] : '' });
    sheetItem(c, 'Jurnal (log)', showLog);
    sheetItem(c, 'Chiqish', () => exitGame(), { danger: true });
  });
});

// keypad (multi-touch)
for (const k of document.querySelectorAll('.key[data-key]')) {
  const code = +k.dataset.key;
  const down = (e) => {
    e.preventDefault();
    if (k.setPointerCapture && e.pointerId !== undefined) { try { k.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } }
    k.classList.add('pressed');
    haptic('light');
    if (emu) emu.keyDown(code);
  };
  const up = (e) => {
    if (!k.classList.contains('pressed')) return;
    e.preventDefault();
    k.classList.remove('pressed');
    if (emu) emu.keyUp(code);
  };
  k.addEventListener('pointerdown', down);
  k.addEventListener('pointerup', up);
  k.addEventListener('pointercancel', up);
  k.addEventListener('lostpointercapture', up);
  k.addEventListener('contextmenu', e => e.preventDefault());
}

// touch screen
const lcd = $('#lcd');
const toGame = (e) => {
  const r = lcd.getBoundingClientRect();
  return [(e.clientX - r.left) * emu.width / r.width, (e.clientY - r.top) * emu.height / r.height];
};
// Two ways to use the screen:
//  - pointer: touches go to the game as-is (for games made for touch phones);
//  - gestures: touches become keys, so key-only games play without the keypad.
//      slide = arrow held while the finger stays (floating joystick),
//      tap = OK (FIRE), hold still = OK held,
//      tap in a bottom corner = left / right soft key,
//      second finger while sliding = OK (e.g. jump while running).
// 'auto' uses pointer only when the game itself handles pointer events.
const touchActive = (e) => emu && $('#sheet').hidden;
const useGestures = () => settings.touch === 'gestures' || (settings.touch !== 'pointer' && !emu.wantsPointer());
const G = { dead: 14, max: 48, holdMs: 220, tapKeyMs: 90 }; // CSS px / ms
const touches = new Map(); // pointerId -> state
const ring = document.createElement('div');
ring.className = 'touch-ring';
ring.hidden = true;
ring.innerHTML = '<i></i>';
$('#lcd-frame').appendChild(ring);

function tapKey(code) {
  emu.keyDown(code);
  setTimeout(() => { if (emu) emu.keyUp(code); }, G.tapKeyMs);
}
function showRing(t) {
  const fr = $('#lcd-frame').getBoundingClientRect();
  ring.hidden = false;
  ring.style.left = (t.ax - fr.left) + 'px';
  ring.style.top = (t.ay - fr.top) + 'px';
  const dot = ring.firstChild;
  const dx = Math.max(-G.max, Math.min(G.max, t.x - t.ax)), dy = Math.max(-G.max, Math.min(G.max, t.y - t.ay));
  dot.style.transform = `translate(${dx}px, ${dy}px)`;
  ring.classList.toggle('on', !!t.key);
}
function setTouchKey(t, code) {
  if (t.key === code) return;
  if (t.key) emu.keyUp(t.key);
  t.key = code;
  if (code) { emu.keyDown(code); haptic('light'); }
}
function gestureMove(t) {
  let dx = t.x - t.ax, dy = t.y - t.ay;
  const d = Math.hypot(dx, dy);
  // drag the anchor along so turning back reacts at once
  if (d > G.max) { t.ax = t.x - dx / d * G.max; t.ay = t.y - dy / d * G.max; dx = t.x - t.ax; dy = t.y - t.ay; }
  if (d < G.dead) {
    if (t.mode === 'dir') setTouchKey(t, 0);
    return;
  }
  clearTimeout(t.holdTimer);
  t.mode = 'dir';
  // keep the current axis unless the other one clearly wins (no flicker on diagonals)
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const cur = t.key === KEY.LEFT || t.key === KEY.RIGHT ? 'x' : t.key === KEY.UP || t.key === KEY.DOWN ? 'y' : null;
  const axis = cur === 'x' ? (ay > ax * 1.4 ? 'y' : 'x') : cur === 'y' ? (ax > ay * 1.4 ? 'x' : 'y') : (ax >= ay ? 'x' : 'y');
  setTouchKey(t, axis === 'x' ? (dx < 0 ? KEY.LEFT : KEY.RIGHT) : (dy < 0 ? KEY.UP : KEY.DOWN));
}

lcd.addEventListener('pointerdown', (e) => {
  if (!touchActive()) return;
  e.preventDefault();
  try { lcd.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  if (!useGestures()) {
    touches.set(e.pointerId, { raw: true });
    emu.pointer('down', ...toGame(e));
    return;
  }
  audio.unlock();
  // another finger is already steering: this one is the action button
  for (const o of touches.values()) {
    if (!o.raw && o.mode === 'dir') { touches.set(e.pointerId, { second: true }); emu.keyDown(KEY.FIRE); haptic('light'); return; }
  }
  const t = { ax: e.clientX, ay: e.clientY, x: e.clientX, y: e.clientY, mode: 'pending', key: 0, t0: performance.now() };
  t.holdTimer = setTimeout(() => { if (t.mode === 'pending') { t.mode = 'hold'; setTouchKey(t, KEY.FIRE); } }, G.holdMs);
  touches.set(e.pointerId, t);
  showRing(t);
});
lcd.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t || !emu) return;
  if (t.raw) { emu.pointer('drag', ...toGame(e)); return; }
  if (t.second) return;
  t.x = e.clientX; t.y = e.clientY;
  if (t.mode === 'hold' && Math.hypot(t.x - t.ax, t.y - t.ay) >= G.dead) setTouchKey(t, 0);
  gestureMove(t);
  showRing(t);
});
const lcdUp = (e) => {
  const t = touches.get(e.pointerId);
  if (!t) return;
  touches.delete(e.pointerId);
  if (!emu) return;
  if (t.raw) { emu.pointer('up', ...toGame(e)); return; }
  if (t.second) { emu.keyUp(KEY.FIRE); return; }
  clearTimeout(t.holdTimer);
  if (t.mode === 'pending' && e.type === 'pointerup') {
    // a quick tap: soft keys in the bottom corners, OK anywhere else
    const r = lcd.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const code = fy > 0.8 && fx < 0.3 ? KEY.SOFT1 : fy > 0.8 && fx > 0.7 ? KEY.SOFT2 : KEY.FIRE;
    haptic('light');
    tapKey(code);
  } else setTouchKey(t, 0);
  if (![...touches.values()].some(o => !o.raw && !o.second)) ring.hidden = true;
};
lcd.addEventListener('pointerup', lcdUp);
lcd.addEventListener('pointercancel', lcdUp);
lcd.addEventListener('lostpointercapture', lcdUp);
lcd.addEventListener('contextmenu', e => e.preventDefault());

// the soft-key labels under the screen work as buttons too
for (const [id, code] of [['#sk-left', KEY.SOFT1], ['#sk-right', KEY.SOFT2]]) {
  $(id).addEventListener('pointerdown', (e) => { if (!touchActive()) return; e.preventDefault(); haptic('light'); tapKey(code); });
}

// physical keyboard
const KEYMAP = {
  ArrowUp: KEY.UP, ArrowDown: KEY.DOWN, ArrowLeft: KEY.LEFT, ArrowRight: KEY.RIGHT, Enter: KEY.FIRE, ' ': KEY.FIRE,
  F1: KEY.SOFT1, F2: KEY.SOFT2, q: KEY.SOFT1, e: KEY.SOFT2, '[': KEY.SOFT1, ']': KEY.SOFT2, Backspace: KEY.CLEAR, Delete: KEY.CLEAR,
  w: KEY.UP, s: KEY.DOWN, a: KEY.LEFT, d: KEY.RIGHT,
  0: KEY.NUM0, 1: KEY.NUM1, 2: KEY.NUM2, 3: KEY.NUM3, 4: KEY.NUM4, 5: KEY.NUM5, 6: KEY.NUM6, 7: KEY.NUM7, 8: KEY.NUM8, 9: KEY.NUM9,
  '*': KEY.STAR, '#': KEY.POUND,
};
const keyFor = (e) => KEYMAP[e.key] ?? KEYMAP[e.key.toLowerCase()];
window.addEventListener('keydown', (e) => {
  if (!emu || !$('#sheet').hidden) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  const k = keyFor(e);
  if (k === undefined) return;
  e.preventDefault();
  if (!e.repeat) emu.keyDown(k);
});
window.addEventListener('keyup', (e) => {
  if (!emu) return;
  const k = keyFor(e);
  if (k !== undefined) emu.keyUp(k);
});

document.addEventListener('visibilitychange', () => {
  if (!emu) return;
  if (document.hidden) { emu.pause(); if (emu.opts.rms) emu.opts.rms.flush(); } else emu.resume();
});
window.addEventListener('pagehide', () => { if (emu) emu.destroy(); });

// -------------------------------------------------------- mandatory channels
// Asks the server who the user is and which channels they still have to join.
async function checkAccess(fresh = false) {
  try {
    const r = await fetch('api/me' + (fresh ? '?fresh=1' : ''), { method: 'POST', headers: authHeaders() });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) return null;
    return await r.json();
  } catch (e) { return null; }
}

function showGate(missing) {
  const box = $('#gate-list');
  box.innerHTML = '';
  for (const c of missing || []) {
    if (!c.url) continue;
    const a = document.createElement('a');
    a.className = 'gate-link';
    a.href = c.url;
    a.textContent = '➕ ' + (c.title || 'Kanal');
    a.addEventListener('click', (e) => { if (tg && /^https:\/\/t\.me\//.test(c.url)) { e.preventDefault(); tgCall(() => tg.openTelegramLink(c.url)); } });
    box.appendChild(a);
  }
  if (emu) { emu.destroy(); emu = null; }
  closeSheet();
  showView('gate');
}

$('#gate-check').addEventListener('click', async () => {
  const b = $('#gate-check');
  b.disabled = true;
  const me = await checkAccess(true);
  b.disabled = false;
  if (me && me.missing && me.missing.length) { showGate(me.missing); toast('Hali hamma kanallarga obuna bo\'lmadingiz', true); return; }
  showView('library');
  showLibrary();
});

// ---------------------------------------------------------------------- boot
requestPersistence();
loadRuntime().catch(e => toast('rt.jar yuklanmadi: ' + e.message, true));
(async () => {
  const me = await checkAccess();
  if (me && me.missing && me.missing.length) { showGate(me.missing); return; }
  showView('library');
  showLibrary();
})();

// for automated tests: run a .jar that is not in the catalog
async function launchBytes(jar, jad = null, midletIndex) {
  const info = await inspectGame(jar, jad);
  const size = info.size || [240, 320];
  return launch('test', midletIndex, { id: 'test-' + info.name, name: info.name, width: size[0], height: size[1], files: { jar, jad } });
}
window.__j2me = { get emu() { return emu; }, launch, launchBytes, saves, get catalog() { return catalog; } };
