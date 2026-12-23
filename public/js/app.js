// Telegram Mini App shell: game library, player screen and keypad.
import { Emulator, inspectGame, RmsStore, KEY, loadRuntime } from './emulator.js';
import { AudioEngine } from './audio.js';
import { InputJudge } from './touch.js';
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
let judge = null; // finds out which input the running game answers
function stopEmu() {
  downKeys.clear();
  if (judge) { judge.stop(); judge = null; }
  if (emu) { emu.destroy(); emu = null; }
}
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
  $('#top').hidden = name !== 'top';
  $('#profile').hidden = name !== 'profile';
  $('#tabs').hidden = !TABS.includes(name);
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  if (tg) tgCall(() => (name === 'player' ? tg.BackButton.show() : tg.BackButton.hide()));
  if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.2')) tgCall(() => (name === 'player' ? tg.enableClosingConfirmation() : tg.disableClosingConfirmation()));
}

// ------------------------------------------------------ ranking and profile
const TABS = ['library', 'top', 'profile'];
for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => {
  showView(b.dataset.tab);
  if (b.dataset.tab === 'top') showTop(); else if (b.dataset.tab === 'profile') showProfile();
});

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
async function getPlayerData(url) {
  const r = await fetch(url, { headers: authHeaders(), cache: 'no-store' });
  if (r.status === 401 || r.status === 404) throw new Error('Bu bo\'lim faqat Telegram ichida, bot orqali ochilganda ishlaydi.');
  if (!r.ok) throw new Error('Ma\'lumot yuklanmadi. Birozdan keyin qayta urining.');
  return r.json();
}
const playedTime = (sec) => { const m = Math.floor(sec / 60); return m < 60 ? `${m} daq` : `${Math.floor(m / 60)} soat ${m % 60} daq`; };
const spinner = () => { const d = el('div', 'empty'); d.appendChild(el('div', 'spinner')); return d; };

let topPeriod = 'week';
async function showTop() {
  const period = topPeriod, box = $('#top-list');
  $('#top-week').classList.toggle('on', period === 'week');
  $('#top-all').classList.toggle('on', period === 'all');
  box.replaceChildren(spinner());
  let d;
  try { d = await getPlayerData('api/top?period=' + period); } catch (e) { if (period === topPeriod) box.replaceChildren(el('p', 'empty', e.message)); return; }
  if (period !== topPeriod) return;
  const row = (p) => {
    const r = el('div', 'rank-row' + (p.me ? ' me' : ''));
    const who = el('div', 'who');
    who.append(el('b', '', p.name + (p.me ? ' (siz)' : '')), el('small', '', `${playedTime(p.minutes * 60)} o'yin · ${p.friends} do'st`));
    r.append(el('div', 'pos', ['🥇', '🥈', '🥉'][p.rank - 1] || String(p.rank)), who, el('div', 'pts', `${p.points} ball`));
    return r;
  };
  box.replaceChildren();
  if (!d.top.length) box.appendChild(el('p', 'empty', 'Hali hech kim ball to\'plamadi. O\'ynang va birinchi bo\'ling!'));
  for (const p of d.top) box.appendChild(row(p));
  if (d.me && !d.top.some(p => p.me)) { box.appendChild(el('p', 'rank-gap', '…')); box.appendChild(row(d.me)); }
}
$('#top-week').addEventListener('click', () => { topPeriod = 'week'; showTop(); });
$('#top-all').addEventListener('click', () => { topPeriod = 'all'; showTop(); });

async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch (e) { /* older WebView */ }
  const t = el('textarea'); t.value = s; document.body.appendChild(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* unsupported */ }
  t.remove();
  return ok;
}

async function showProfile() {
  const box = $('#profile-body');
  box.replaceChildren(spinner());
  let d;
  try { d = await getPlayerData('api/profile'); } catch (e) { box.replaceChildren(el('p', 'empty', e.message)); return; }
  const head = el('div', 'prof-head');
  const ava = el('div', 'avatar', (d.name || '?').trim().charAt(0).toUpperCase());
  const photo = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.photo_url;
  if (photo) { const i = el('img'); i.alt = ''; i.onload = () => ava.replaceChildren(i); i.src = photo; }
  const id = el('div', 'who');
  const since = d.joined ? new Date(d.joined).toLocaleDateString('ru-RU') + ' dan beri' : '';
  id.append(el('h2', '', d.name || 'O\'yinchi'), el('small', '', [d.username && '@' + d.username, since].filter(Boolean).join(' · ')));
  head.append(ava, id);

  const tiles = el('div', 'tiles');
  for (const [v, k] of [[d.rank ? d.rank + '-o\'rin' : '—', 'Umumiy reyting'], [d.points, 'Ball'], [playedTime(d.seconds), 'O\'ynalgan vaqt'], [d.friends, 'Taklif qilingan do\'st']]) {
    const t = el('div', 'tile'); t.append(el('b', '', String(v)), el('small', '', k)); tiles.appendChild(t);
  }

  const inv = el('div', 'card');
  const share = el('button', 'pill-btn', '📤 Do\'stlarga yuborish'), copy = el('button', 'pill-btn alt', 'Nusxa olish');
  share.addEventListener('click', () => {
    const u = `https://t.me/share/url?url=${encodeURIComponent(d.link)}&text=${encodeURIComponent('🎮 Eski Nokia o\'yinlarini Telegram\'da o\'ynaymiz!')}`;
    if (tg && tg.openTelegramLink) tgCall(() => tg.openTelegramLink(u)); else window.open(u, '_blank');
  });
  copy.addEventListener('click', async () => toast(await copyText(d.link) ? 'Havola nusxalandi' : 'Nusxa olib bo\'lmadi', false));
  const btns = el('div', 'btns'); btns.append(share, copy);
  inv.append(el('b', '', '👥 Do\'stlarni taklif qiling'),
    el('p', '', `Har bir yangi do'st uchun ${d.perFriend} ball, har daqiqa o'yin uchun ${d.perMinute} ball.`), el('div', 'link', d.link), btns);

  box.replaceChildren(head, tiles, inv);
  const fav = d.favourites.map(f => ({ g: catalog.find(x => x.id === f.game), s: f.seconds })).filter(f => f.g);
  if (fav.length) {
    const c = el('div', 'card');
    c.appendChild(el('b', '', '🎮 Ko\'p o\'ynaganlaringiz'));
    for (const f of fav) { const b = el('button', 'fav'); b.append(el('span', '', f.g.name), el('small', '', playedTime(f.s))); b.addEventListener('click', () => launch(f.g.id)); c.appendChild(b); }
    box.appendChild(c);
  }
}

// Play time for the ranking: counted only while the game is visible and the player is active.
const play = { game: null, ms: 0, last: 0, input: 0 };
const IDLE_MS = 120000, REPORT_MS = 120000;
function postPlay(path, data) {
  if (!initData()) return;
  fetch(path, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(data) }).catch(() => {});
}
function countPlayTime() {
  const now = Date.now();
  if (play.game && !document.hidden && now - play.input < IDLE_MS) play.ms += Math.min(now - play.last, 5000);
  play.last = now;
}
function reportPlayTime() {
  countPlayTime();
  const seconds = Math.floor(play.ms / 1000);
  if (!play.game || seconds < 1) return;
  play.ms -= seconds * 1000;
  postPlay('api/play', { game: play.game, seconds });
}
function startPlay(id) { play.game = id; play.ms = 0; play.last = play.input = Date.now(); postPlay('api/play', { game: id, start: true }); }
function stopPlay() { reportPlayTime(); play.game = null; }
setInterval(() => { if (!play.game) return; countPlayTime(); if (play.ms >= REPORT_MS) reportPlayTime(); }, 2000);
for (const ev of ['pointerdown', 'pointermove', 'keydown']) window.addEventListener(ev, () => { play.input = Date.now(); }, { capture: true, passive: true });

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
      sheetItem(c, label, () => {
        const was = settings.keypad;
        settings.keypad = k; saveSettings(); applyKeypadMode(); layout();
        if (emu && emu.askedTouch && (was === 'hidden') !== (k === 'hidden')) toast('Tugmalar ishlamasa, o\'yinni qayta boshlang: ⋮ → Qayta boshlash');
      }, { sel: settings.keypad === k });
    }
  });
}

// Some games draw everything sideways, for a phone held on its side. The screen can be turned here instead
// (0, -90 or 90 degrees, kept per game); touches and arrows are turned with it.
const turnOf = (g) => (g && prefs[g.id] && prefs[g.id].turn) || 0;
let turn = 0;
const ARROWS = [KEY.UP, KEY.RIGHT, KEY.DOWN, KEY.LEFT]; // clockwise
function turnKey(code) {
  const i = ARROWS.indexOf(code);
  // lists and forms are not turned, see layout()
  return i < 0 || !turn || !emu.isCanvas(emu.current) ? code : ARROWS[(i + (turn < 0 ? 1 : 3)) % 4];
}
function setTurn(t) {
  turn = t;
  $('#btn-turn').classList.toggle('on', !!t);
  layout();
}
$('#btn-turn').addEventListener('click', () => {
  if (!emu || !currentGame) return;
  for (const code of [...downKeys.keys()]) keyUp(code);
  setTurn(turn === 0 ? -90 : turn < 0 ? 90 : 0);
  if (catalog.includes(currentGame)) { prefOf(currentGame).turn = turn; savePrefs(); }
});

function layout() {
  if (!emu) return;
  const area = $('#screen-area');
  const W = turn ? emu.height : emu.width, H = turn ? emu.width : emu.height;
  // the 9px padding of #screen-area holds the 7px bezel drawn around the screen
  const cs = getComputedStyle(area);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight), padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const sb = $('.softbar').offsetHeight + 4;
  const aw = area.clientWidth - padX, ah = area.clientHeight - padY - sb;
  let s = Math.min(aw / W, ah / H);
  // snap to a whole multiple only when that costs almost nothing, so pixels stay even
  if (s >= 1) { const f = Math.floor(s); if (f / s > 0.93) s = f; }
  s = Math.max(0.5, s);
  const c = $('#lcd'), fw = Math.floor(W * s), fh = Math.floor(H * s);
  const cw = turn ? fh : fw, ch = turn ? fw : fh;
  c.style.width = cw + 'px';
  c.style.height = ch + 'px';
  // the canvas is turned around its centre inside the frame; the overlay with lists and forms stays upright
  c.style.left = (fw - cw) / 2 + 'px';
  c.style.top = (fh - ch) / 2 + 'px';
  c.style.transform = turn ? `rotate(${turn}deg)` : '';
  $('#lcd-frame').style.width = fw + 'px';
  $('#lcd-frame').style.height = fh + 'px';
  $('.softbar').style.width = Math.floor(W * s) + 'px';
}
window.addEventListener('resize', layout);
if (tg) tgCall(() => tg.onEvent('viewportChanged', layout));

async function launch(id, midletIndex, temp) {
  stopPlay();
  stopEmu();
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
      touch: settings.keypad === 'hidden' && navigator.maxTouchPoints > 0, // some games ignore the keys when the phone has a touch screen
      onSoftKeys: (l, r) => { $('#sk-left').textContent = l; $('#sk-right').textContent = r; },
      onMenu: (labels, pick) => openSheet('Menyu', (c) => labels.forEach((lb, i) => sheetItem(c, lb, () => pick(i)))),
      onExit: () => exitGame(true),
      onError: (msg, info) => {
        const threeD = info && info.needs3d;
        if (!temp) postPlay('api/report', { game: g.id, error: (threeD ? '3D (M3G) kerak: ' : '') + msg });
        showError(threeD ? 'Bu 3D o\'yin, lekin qurilmangizda 3D grafika (WebGL) ishlamadi yoki o\'yin qo\'llab-quvvatlanmaydigan 3D dvigateldan foydalanadi.' : msg, threeD);
      },
      onVibrate: (ms) => {
        if (!settings.haptics) return;
        if (tg && tg.HapticFeedback && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1')) tgCall(() => tg.HapticFeedback.impactOccurred(ms > 200 ? 'heavy' : 'medium'));
        else if (navigator.vibrate) navigator.vibrate(Math.min(ms, 1000));
      },
      onOpenUrl: (url) => { if (/^https?:/i.test(url)) { if (tg) tgCall(() => tg.openLink(url)); else window.open(url, '_blank'); } },
    });
    judge = new InputJudge($('#lcd'), tapKey, () => emu && emu.current);
    setTurn(turnOf(temp ? null : g));
    if (!settings.touchHint) { settings.touchHint = true; saveSettings(); toast('Ekranni suring — strelka, bosing — OK, pastki burchaklar — soft tugmalar. Klaviatura: ⋮ → Klaviatura'); }
    await emu.start(info, midletIndex || 0);
    if (!temp) { prefOf(g).last = Date.now(); savePrefs(); startPlay(g.id); }
  } catch (e) {
    if (e && e.handled) return;
    if (e && e.access) { exitGame(); toast(e.message, true); return; }
    console.error(e);
    if (!temp && !(e instanceof TypeError && /fetch|network|load failed/i.test(e.message))) postPlay('api/report', { game: g.id, error: e && e.message ? e.message : String(e) });
    showError(e && e.message ? e.message : String(e));
  } finally {
    $('#loading').hidden = true;
  }
}

function showError(msg, final) {
  openSheet('O\'yinda xatolik', (c) => {
    const p = document.createElement('div');
    p.className = 'error-box';
    p.textContent = final ? msg : msg + '\n\nBu o\'yin emulyatorda hali to\'liq qo\'llab-quvvatlanmasligi mumkin. Ekran o\'lchamini o\'zgartirib ko\'ring.';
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
  stopPlay();
  stopEmu();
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

// Every key goes to the game through here: the judge may turn arrows into numbers (touch.js).
const downKeys = new Map(); // pressed key -> { key: after turning the screen, real: key the game got, before: picture at that moment }
function keyDown(code) {
  if (!emu) return;
  const key = turnKey(code), real = judge ? judge.map(key) : key;
  downKeys.set(code, { key, real, before: judge && !downKeys.size && emu.isCanvas(emu.current) ? judge.begin() : null });
  emu.keyDown(real);
}
function keyUp(code) {
  const k = downKeys.get(code);
  if (!k) return;
  downKeys.delete(code);
  if (!emu) return;
  emu.keyUp(k.real);
  if (k.before && judge) judge.keyDone(k.before, k.key);
}

// keypad (multi-touch)
for (const k of document.querySelectorAll('.key[data-key]')) {
  const code = +k.dataset.key;
  const down = (e) => {
    e.preventDefault();
    if (k.setPointerCapture && e.pointerId !== undefined) { try { k.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } }
    k.classList.add('pressed');
    haptic('light');
    keyDown(code);
  };
  const up = (e) => {
    if (!k.classList.contains('pressed')) return;
    e.preventDefault();
    k.classList.remove('pressed');
    keyUp(code);
  };
  k.addEventListener('pointerdown', down);
  k.addEventListener('pointerup', up);
  k.addEventListener('pointercancel', up);
  k.addEventListener('lostpointercapture', up);
  k.addEventListener('contextmenu', e => e.preventDefault());
}

// touch screen
const lcd = $('#lcd');
// place of a touch on the game's own screen, 0..1
const place = (e) => {
  const r = lcd.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
  return turn < 0 ? [1 - v, u] : turn > 0 ? [v, 1 - u] : [u, v];
};
const toGame = (e) => { const [x, y] = place(e); return [x * emu.width, y * emu.height]; };
// Two ways to use the screen:
//  - pointer: touches go to the game as-is (for games made for touch phones);
//  - gestures: touches become keys, so key-only games play without the keypad.
//      slide = arrow held while the finger stays (floating joystick),
//      tap = OK (FIRE), hold still = OK held,
//      tap in a bottom corner = left / right soft key,
//      second finger while sliding = OK (e.g. jump while running).
// 'auto' uses pointer only when the game itself handles pointer events, and checks that it really reacts (touch.js).
const touchActive = (e) => emu && $('#sheet').hidden;
const useGestures = () => settings.touch === 'gestures' || (settings.touch !== 'pointer' && ((judge && judge.keysOnly) || !emu.wantsPointer()));
const G = { dead: 14, max: 48, holdMs: 220, tapKeyMs: 90 }; // CSS px / ms
const touches = new Map(); // pointerId -> state
const ring = document.createElement('div');
ring.className = 'touch-ring';
ring.hidden = true;
ring.innerHTML = '<i></i>';
$('#lcd-frame').appendChild(ring);

function tapKey(code) {
  keyDown(code);
  setTimeout(() => keyUp(code), G.tapKeyMs);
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
  if (t.key) keyUp(t.key);
  t.key = code;
  if (code) { keyDown(code); haptic('light'); }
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
    const probe = settings.touch === 'auto' && judge && !touches.size;
    touches.set(e.pointerId, { raw: true, ax: e.clientX, ay: e.clientY, before: probe ? judge.begin() : null });
    emu.pointer('down', ...toGame(e));
    return;
  }
  audio.unlock();
  // another finger is already steering: this one is the action button
  for (const o of touches.values()) {
    if (!o.raw && o.mode === 'dir') { touches.set(e.pointerId, { second: true }); keyDown(KEY.FIRE); haptic('light'); return; }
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
function cornerKey(e) {
  const [fx, fy] = place(e);
  return fy > 0.8 && fx < 0.3 ? KEY.SOFT1 : fy > 0.8 && fx > 0.7 ? KEY.SOFT2 : KEY.FIRE;
}
// the key a finished touch stands for: a slide is an arrow, a tap is OK or a soft key
function keyForTouch(t, e) {
  const dx = e.clientX - t.ax, dy = e.clientY - t.ay;
  if (Math.hypot(dx, dy) < G.dead) return cornerKey(e);
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? KEY.LEFT : KEY.RIGHT) : (dy < 0 ? KEY.UP : KEY.DOWN);
}
const lcdUp = (e) => {
  const t = touches.get(e.pointerId);
  if (!t) return;
  touches.delete(e.pointerId);
  if (!emu) return;
  if (t.raw) {
    emu.pointer('up', ...toGame(e));
    if (t.before && judge) judge.end(t.before, e.type === 'pointerup' ? keyForTouch(t, e) : 0);
    return;
  }
  if (t.second) { keyUp(KEY.FIRE); return; }
  clearTimeout(t.holdTimer);
  if (t.mode === 'pending' && e.type === 'pointerup') {
    // a quick tap: soft keys in the bottom corners, OK anywhere else
    haptic('light');
    tapKey(cornerKey(e));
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
  if (!e.repeat) keyDown(k);
});
window.addEventListener('keyup', (e) => {
  if (!emu) return;
  const k = keyFor(e);
  if (k !== undefined) keyUp(k);
});

document.addEventListener('visibilitychange', () => {
  if (!emu) return;
  if (document.hidden) { reportPlayTime(); emu.pause(); if (emu.opts.rms) emu.opts.rms.flush(); } else emu.resume();
});
window.addEventListener('pagehide', () => { stopPlay(); stopEmu(); });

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
  stopEmu();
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
window.__j2me = { get emu() { return emu; }, get judge() { return judge; }, launch, launchBytes, saves, get catalog() { return catalog; } };
