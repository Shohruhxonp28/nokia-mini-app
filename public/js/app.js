// Telegram Mini App shell: game library, player screen and keypad.
import { Emulator, inspectGame, RmsStore, KEY, loadRuntime, decodeImageBytes } from './emulator.js';
import { AudioEngine } from './audio.js';
import { storage, hashBytes } from './storage.js';

const $ = (s) => document.querySelector(s);
const TG = window.Telegram && window.Telegram.WebApp;
const tg = TG && TG.platform && TG.platform !== 'unknown' ? TG : null;

const SIZES = [[128, 128], [128, 160], [176, 208], [176, 220], [208, 208], [240, 320], [320, 240], [352, 416], [360, 640], [640, 360]];
const DEFAULT_SIZE = [240, 320];

const settings = Object.assign({ sound: true, haptics: true, keypad: 'full' }, JSON.parse(localStorage.getItem('j2me-settings') || '{}'));
const saveSettings = () => localStorage.setItem('j2me-settings', JSON.stringify(settings));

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
async function renderLibrary() {
  const list = (await storage.listGames()).sort((a, b) => (b.lastPlayed || b.added) - (a.lastPlayed || a.added));
  const box = $('#games');
  box.innerHTML = '';
  $('#empty').hidden = list.length > 0;
  for (const g of list) {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    const icon = document.createElement('div');
    icon.className = 'icon';
    if (g.icon) icon.style.backgroundImage = `url(${g.icon})`; else icon.textContent = '🎮';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = g.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = [g.vendor, `${g.width}×${g.height}`].filter(Boolean).join(' · ');
    const more = document.createElement('button');
    more.className = 'more';
    more.textContent = '⋯';
    more.setAttribute('aria-label', 'Sozlamalar');
    more.addEventListener('click', (e) => { e.stopPropagation(); gameMenu(g); });
    card.append(icon, name, meta, more);
    if (g.builtin) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Demo'; card.appendChild(b); }
    card.addEventListener('click', () => launch(g.id));
    box.appendChild(card);
  }
}

function gameMenu(g) {
  openSheet(g.name, (c) => {
    sheetItem(c, 'O\'ynash', () => launch(g.id));
    sheetItem(c, 'Ekran o\'lchami', () => sizeMenu(g, false), { note: `${g.width}×${g.height}` });
    sheetItem(c, 'Saqlanishlarni o\'chirish', async () => {
      if (await confirmDialog('Bu o\'yinning saqlangan natijalari o\'chirilsinmi?')) { await storage.deleteSave(g.id); toast('Saqlanishlar o\'chirildi'); }
    });
    sheetItem(c, 'O\'yinni o\'chirish', async () => {
      if (!(await confirmDialog(`"${g.name}" o'chirilsinmi?`))) return;
      await storage.deleteGame(g.id);
      if (g.builtin) localStorage.setItem('j2me-demo-removed', '1');
      renderLibrary();
    }, { danger: true });
  });
}

function sizeMenu(g, restart) {
  openSheet('Ekran o\'lchami', (c) => {
    for (const [w, h] of SIZES) {
      sheetItem(c, `${w} × ${h}`, async () => {
        g.width = w; g.height = h;
        await storage.putGame(g);
        if (restart) launch(g.id); else renderLibrary();
      }, { sel: g.width === w && g.height === h, note: w === 128 && h === 128 ? 'Series 40 (eski)' : w === 176 && h === 208 ? 'Series 60' : w === 240 && h === 320 ? 'Ko\'p o\'yinlar uchun' : '' });
    }
  });
}

async function iconDataUrl(bytes) {
  if (!bytes) return null;
  const c = await decodeImageBytes(bytes);
  if (!c) return null;
  try { return c.toDataURL('image/png'); } catch (e) { return null; }
}

async function addGameFromBytes(jarBuf, jadText, opts = {}) {
  const info = await inspectGame(jarBuf, jadText);
  if (!info.midlets.length) throw new Error('Bu faylda J2ME o\'yini (MIDlet) topilmadi');
  const id = opts.id || hashBytes(jarBuf);
  const existing = await storage.getGame(id);
  const size = info.size || (existing ? [existing.width, existing.height] : DEFAULT_SIZE);
  const g = {
    id,
    name: info.name,
    vendor: info.vendor,
    version: info.version,
    icon: await iconDataUrl(info.icon),
    jar: jarBuf,
    jad: jadText || null,
    width: existing ? existing.width : size[0],
    height: existing ? existing.height : size[1],
    added: existing ? existing.added : Date.now(),
    lastPlayed: existing ? existing.lastPlayed : 0,
    builtin: !!opts.builtin,
  };
  await storage.putGame(g);
  return g;
}

$('#add-game').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  const jads = files.filter(f => /\.jad$/i.test(f.name));
  const jars = files.filter(f => !/\.jad$/i.test(f.name));
  if (!jars.length) { toast('.jad bilan birga .jar faylini ham tanlang', true); return; }
  let added = 0;
  for (const f of jars) {
    try {
      const base = f.name.replace(/\.[^.]+$/, '').toLowerCase();
      const jad = jads.find(j => j.name.replace(/\.[^.]+$/, '').toLowerCase() === base) || (jads.length === 1 && jars.length === 1 ? jads[0] : null);
      const jadText = jad ? await jad.text() : null;
      const g = await addGameFromBytes(await f.arrayBuffer(), jadText);
      added++;
      toast(`"${g.name}" qo'shildi`);
    } catch (err) {
      console.error(err);
      toast(`${f.name}: ${/ZIP|JAR/i.test(err.message) ? 'bu .jar fayl emas' : err.message}`, true);
    }
  }
  if (added) renderLibrary();
});

async function ensureDemo() {
  if (localStorage.getItem('j2me-demo-removed')) return;
  if (await storage.getGame('demo-snake')) return;
  try {
    const r = await fetch('demo.jar');
    if (!r.ok) return;
    await addGameFromBytes(await r.arrayBuffer(), null, { id: 'demo-snake', builtin: true });
  } catch (e) { console.warn('demo', e); }
}

// ------------------------------------------------------------------- player
function showView(name) {
  $('#library').hidden = name !== 'library';
  $('#player').hidden = name !== 'player';
  if (tg) tgCall(() => (name === 'player' ? tg.BackButton.show() : tg.BackButton.hide()));
  if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.2')) tgCall(() => (name === 'player' ? tg.enableClosingConfirmation() : tg.disableClosingConfirmation()));
}

function applyKeypadMode() {
  const kp = $('#keypad');
  kp.hidden = settings.keypad === 'hidden';
  kp.classList.toggle('compact', settings.keypad === 'compact');
}

function layout() {
  if (!emu) return;
  const area = $('#screen-area');
  const W = emu.width, H = emu.height;
  const aw = area.clientWidth - 24, ah = area.clientHeight - 40;
  let s = Math.min(aw / W, ah / H);
  if (s >= 1) { const f = Math.floor(s); if (f / s > 0.8) s = f; }
  s = Math.max(0.5, s);
  const c = $('#lcd');
  c.style.width = Math.floor(W * s) + 'px';
  c.style.height = Math.floor(H * s) + 'px';
  $('#lcd-frame').style.width = Math.floor(W * s) + 'px';
  $('.softbar').style.width = Math.floor(W * s) + 'px';
}
window.addEventListener('resize', layout);
if (tg) tgCall(() => tg.onEvent('viewportChanged', layout));

async function launch(id, midletIndex) {
  if (emu) { emu.destroy(); emu = null; }
  const g = await storage.getGame(id);
  if (!g) return;
  currentGame = g;
  audio.unlock();
  showView('player');
  applyKeypadMode();
  $('#game-title').textContent = g.name;
  $('#sk-left').textContent = '';
  $('#sk-right').textContent = '';
  $('#loading').hidden = false;
  try {
    const info = await inspectGame(g.jar, g.jad);
    if (info.midlets.length > 1 && midletIndex === undefined) {
      $('#loading').hidden = true;
      openSheet('Qaysi ilovani ishga tushirish?', (c) => info.midlets.forEach((m, i) => sheetItem(c, m.name || m.cls, () => launch(id, i))));
      return;
    }
    const save = await storage.getSave(g.id);
    const rms = new RmsStore(save, (data) => storage.putSave(g.id, data).catch(e => console.warn('save failed', e)));
    emu = new Emulator({
      canvas: $('#lcd'),
      overlay: $('#lcd-overlay'),
      width: g.width,
      height: g.height,
      audio,
      rms,
      onSoftKeys: (l, r) => { $('#sk-left').textContent = l; $('#sk-right').textContent = r; },
      onMenu: (labels, pick) => openSheet('Menyu', (c) => labels.forEach((lb, i) => sheetItem(c, lb, () => pick(i)))),
      onExit: () => exitGame(true),
      onError: (msg) => showError(msg),
      onVibrate: (ms) => {
        if (tg && tg.HapticFeedback && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1')) tgCall(() => tg.HapticFeedback.impactOccurred(ms > 200 ? 'heavy' : 'medium'));
        else if (navigator.vibrate) navigator.vibrate(Math.min(ms, 1000));
      },
      onOpenUrl: (url) => { if (/^https?:/i.test(url)) { if (tg) tgCall(() => tg.openLink(url)); else window.open(url, '_blank'); } },
    });
    layout();
    await emu.start(info, midletIndex || 0);
    g.lastPlayed = Date.now();
    storage.putGame(g);
  } catch (e) {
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
    sheetItem(c, 'Ekran o\'lchami', () => sizeMenu(g, true), { note: `${g.width}×${g.height}` });
    sheetItem(c, 'Ovoz', () => { settings.sound = !settings.sound; audio.setMuted(!settings.sound); saveSettings(); }, { note: settings.sound ? 'Yoqilgan' : 'O\'chirilgan' });
    sheetItem(c, 'Tebranish', () => { settings.haptics = !settings.haptics; saveSettings(); }, { note: settings.haptics ? 'Yoqilgan' : 'O\'chirilgan' });
    sheetItem(c, 'Klaviatura', () => {
      settings.keypad = settings.keypad === 'full' ? 'compact' : settings.keypad === 'compact' ? 'hidden' : 'full';
      saveSettings(); applyKeypadMode(); layout();
    }, { note: { full: 'To\'liq', compact: 'Ixcham', hidden: 'Yashirilgan' }[settings.keypad] });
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
let pointerDown = false;
lcd.addEventListener('pointerdown', (e) => {
  if (!emu) return;
  e.preventDefault();
  try { lcd.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  pointerDown = true;
  emu.pointer('down', ...toGame(e));
});
lcd.addEventListener('pointermove', (e) => { if (emu && pointerDown) emu.pointer('drag', ...toGame(e)); });
const lcdUp = (e) => { if (emu && pointerDown) { pointerDown = false; emu.pointer('up', ...toGame(e)); } };
lcd.addEventListener('pointerup', lcdUp);
lcd.addEventListener('pointercancel', lcdUp);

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
  if (document.hidden) emu.pause(); else emu.resume();
});
window.addEventListener('pagehide', () => { if (emu) emu.destroy(); });

// ---------------------------------------------------------------------- boot
(async () => {
  showView('library');
  loadRuntime().catch(e => toast('rt.jar yuklanmadi: ' + e.message, true));
  try {
    await ensureDemo();
    await renderLibrary();
  } catch (e) {
    console.error(e);
    toast('Xotira (IndexedDB) ishlamayapti: ' + e.message, true);
  }
})();

// for automated tests
window.__j2me = { get emu() { return emu; }, launch, addGameFromBytes, storage, renderLibrary };
