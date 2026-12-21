// Runs one J2ME game: connects the JVM to a screen, keys, sound and storage.
import { readZip, parseManifest } from './vm/zip.js';
import { JVM } from './vm/jvm.js';
import { langNatives } from './vm/natives-lang.js';
import { midpNatives, EV } from './vm/natives-midp.js';
import { AudioEngine } from './audio.js';

let rtFilesPromise = null;
export function loadRuntime(url = 'rt.jar') {
  if (!rtFilesPromise) {
    rtFilesPromise = fetch(url).then(r => {
      if (!r.ok) throw new Error('rt.jar: HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(b => readZip(b));
    rtFilesPromise.catch(() => { rtFilesPromise = null; });
  }
  return rtFilesPromise;
}

export const KEY = {
  UP: -1, DOWN: -2, LEFT: -3, RIGHT: -4, FIRE: -5, SOFT1: -6, SOFT2: -7, CLEAR: -8, SEND: -10, END: -11,
  NUM0: 48, NUM1: 49, NUM2: 50, NUM3: 51, NUM4: 52, NUM5: 53, NUM6: 54, NUM7: 55, NUM8: 56, NUM9: 57, STAR: 42, POUND: 35,
};

const IMAGE_EXT = /\.(png|gif|jpe?g|bmp)$/i;
function isImageMagic(b) {
  return b.length > 8 && ((b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) || (b[0] === 0xff && b[1] === 0xd8));
}

export function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export async function decodeImageBytes(bytes) {
  try {
    const blob = new Blob([bytes]);
    let bmp;
    if (typeof createImageBitmap === 'function') {
      bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(blob));
    } else {
      bmp = await new Promise((res, rej) => {
        const img = new Image();
        const url = URL.createObjectURL(blob);
        img.onload = () => { URL.revokeObjectURL(url); res(img); };
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
        img.src = url;
      });
    }
    const c = createCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    c.$ctx = ctx;
    ctx.drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return c;
  } catch (e) {
    return null;
  }
}

// Reads a JAR (and optional JAD) and returns its description.
export async function inspectGame(jarBytes, jadText) {
  const files = await readZip(jarBytes);
  const mf = files.get('META-INF/MANIFEST.MF');
  const attrs = mf ? parseManifest(new TextDecoder().decode(mf)) : new Map();
  if (jadText) for (const [k, v] of parseManifest(jadText)) attrs.set(k, v);
  const midlets = [];
  for (let i = 1; i < 50; i++) {
    const v = attrs.get('MIDlet-' + i);
    if (!v) break;
    const parts = v.split(',').map(s => s.trim());
    midlets.push({ name: parts[0] || 'MIDlet', icon: parts[1] || '', cls: parts.length > 2 ? parts[parts.length - 1] : '' });
  }
  if (!midlets.length) {
    // no manifest entry: guess a class that extends MIDlet (look for the string in class files)
    for (const [name, data] of files) {
      if (!name.endsWith('.class')) continue;
      const s = new TextDecoder('latin1').decode(data);
      if (s.includes('javax/microedition/midlet/MIDlet') && /startApp/.test(s)) {
        midlets.push({ name: attrs.get('MIDlet-Name') || name.replace(/\.class$/, ''), icon: '', cls: name.replace(/\.class$/, '').replace(/\//g, '.') });
        break;
      }
    }
  }
  const name = attrs.get('MIDlet-Name') || (midlets[0] && midlets[0].name) || 'O\'yin';
  let iconPath = attrs.get('MIDlet-Icon') || (midlets[0] && midlets[0].icon) || '';
  iconPath = iconPath.replace(/^\//, '');
  const icon = iconPath ? findFile(files, iconPath) : null;
  let size = null;
  const ds = attrs.get('Nokia-MIDlet-Original-Display-Size') || attrs.get('Nokia-MIDlet-Target-Display-Size');
  if (ds) { const m = ds.match(/(\d+)\s*[,x]\s*(\d+)/); if (m) size = [+m[1], +m[2]]; }
  return {
    files, attrs, midlets, name,
    vendor: attrs.get('MIDlet-Vendor') || '',
    version: attrs.get('MIDlet-Version') || '',
    icon, size,
  };
}

function findFile(files, name) {
  name = name.replace(/^\/+/, '');
  let f = files.get(name);
  if (f) return f;
  if (!files.$lower) {
    files.$lower = new Map();
    for (const k of files.keys()) files.$lower.set(k.toLowerCase(), k);
  }
  const k = files.$lower.get(name.toLowerCase());
  return k ? files.get(k) : null;
}

// In-memory record stores with a persistence callback.
export class RmsStore {
  constructor(data, onChange) {
    this.stores = new Map();
    this.onChange = onChange;
    this.timer = null;
    if (data) {
      for (const [name, st] of Object.entries(data)) {
        const recs = new Map();
        for (const [id, b64] of Object.entries(st.records)) recs.set(+id, b64ToBytes(b64));
        this.stores.set(name, { nextId: st.nextId, version: st.version, records: recs });
      }
    }
  }
  list() { return [...this.stores.keys()]; }
  exists(n) { return this.stores.has(n); }
  create(n) { this.stores.set(n, { nextId: 1, version: 0, records: new Map() }); this.changed(); }
  remove(n) { this.stores.delete(n); this.changed(); }
  get(n) { return this.stores.get(n); }
  changed() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 700);
  }
  // writes only when something changed since the last write
  flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    if (this.onChange) this.onChange(this.serialize());
  }
  serialize() {
    const out = {};
    for (const [name, st] of this.stores) {
      const recs = {};
      for (const [id, b] of st.records) recs[id] = bytesToB64(b);
      out[name] = { nextId: st.nextId, version: st.version, records: recs };
    }
    return out;
  }
}
function bytesToB64(b) { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }
function b64ToBytes(s) { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; }

export class Emulator {
  constructor(opts) {
    this.opts = opts;
    this.width = opts.width || 240;
    this.height = opts.height || 320;
    this.lcd = opts.canvas;           // visible <canvas>
    this.overlay = opts.overlay;      // <div> for high-level screens
    this.lcd.width = this.width;
    this.lcd.height = this.height;
    this.lcdCtx = this.lcd.getContext('2d');
    this.lcdCtx.imageSmoothingEnabled = false;
    this.lcdCtx.fillStyle = '#000';
    this.lcdCtx.fillRect(0, 0, this.width, this.height);
    this.screenCanvas = createCanvas(this.width, this.height);
    this.audio = opts.audio || new AudioEngine();
    this.current = null;
    this.logLines = [];
    this.images = new Map();
    this.heldKeys = new Map();
    this.running = false;
    this.focusIndex = 0;
  }

  log(s, err) {
    this.logLines.push((err ? '! ' : '') + s);
    if (this.logLines.length > 500) this.logLines.splice(0, 100);
    (err ? console.warn : console.log)('[game] ' + s);
    if (this.opts.onLog) this.opts.onLog(s, err);
  }

  async start(game, midletIndex = 0) {
    const rt = await loadRuntime(this.opts.runtimeUrl);
    this.game = game;
    const files = game.files;
    // decode every image in the JAR up front so Image.createImage(String) is synchronous
    const jobs = [];
    for (const [name, data] of files) {
      if (name.endsWith('.class') || name.startsWith('META-INF/')) continue;
      if (IMAGE_EXT.test(name) || isImageMagic(data)) {
        jobs.push(decodeImageBytes(data).then(c => { if (c) this.images.set(name, c); }));
      }
    }
    await Promise.all(jobs);

    const vm = new JVM({
      findClassBytes: (n) => rt.get(n + '.class') || files.get(n + '.class') || null,
      log: (s, err) => this.log(s, err),
      onThreadDeath: (t, err) => this.threadDied(t, err),
    });
    this.vm = vm;
    const host = this.makeHost();
    const midp = midpNatives(vm, host);
    this.midp = midp;
    vm.registerNatives(langNatives(vm, {
      getResource: (n) => findFile(files, n),
      properties: this.properties(),
      exit: () => this.exit(),
      log: (s, e) => this.log(s, e),
    }));
    vm.registerNatives(midp.natives);
    vm.init();
    this.canvasClass = vm.loadClass('javax/microedition/lcdui/Canvas');
    this.screenClasses = {
      list: vm.loadClass('javax/microedition/lcdui/List'),
      form: vm.loadClass('javax/microedition/lcdui/Form'),
      alert: vm.loadClass('javax/microedition/lcdui/Alert'),
      textbox: vm.loadClass('javax/microedition/lcdui/TextBox'),
    };
    const m = game.midlets[midletIndex];
    if (!m || !m.cls) throw new Error('MIDlet klassi topilmadi (MANIFEST.MF da MIDlet-1 yo\'q)');
    const midletClass = vm.loadClass('javax/microedition/midlet/MIDlet');
    const startM = midletClass.methods.get('start(Ljava/lang/String;)V');
    this.mainThread = vm.newThread('main');
    this.running = true;
    vm.startThread(this.mainThread, startM, [m.cls], midletClass);
    this.watchStart();
  }

  properties() {
    return {
      'microedition.platform': 'Nokia6300/07.21',
      'microedition.configuration': 'CLDC-1.1',
      'microedition.profiles': 'MIDP-2.0',
      'microedition.locale': 'en-US',
      'microedition.encoding': 'UTF-8',
      'microedition.media.version': '1.1',
      'supports.mixing': 'true',
      'supports.audio.capture': 'false',
      'supports.video.capture': 'false',
      'microedition.commports': '',
      'microedition.hostname': 'localhost',
      'com.nokia.keyboard.type': 'PhoneKeypad',
      'com.nokia.mid.ui.version': '1.4',
    };
  }

  makeHost() {
    const self = this;
    return {
      get width() { return self.width; },
      get height() { return self.height; },
      screenCanvas: this.screenCanvas,
      createCanvas,
      present(c) {
        self.lcdCtx.drawImage(c, 0, 0);
        self.framesPresented = (self.framesPresented || 0) + 1;
      },
      setCurrent(d) { self.setCurrent(d); },
      isCurrent(d) { return self.current === d; },
      commandsChanged(d) { if (d === self.current) self.updateSoftKeys(); },
      screenChanged(d) { if (d === self.current && !self.isCanvas(d)) self.renderScreen(); },
      vibrate(ms) { if (ms > 0 && self.opts.onVibrate) self.opts.onVibrate(ms); },
      getImage(name) {
        name = name.replace(/^\/+/, '');
        let c = self.images.get(name);
        if (!c) {
          for (const [k, v] of self.images) if (k.toLowerCase() === name.toLowerCase()) { c = v; break; }
        }
        return c || null;
      },
      getResource(name) { return findFile(self.game.files, name); },
      decodeImage: decodeImageBytes,
      rms: this.opts.rms,
      audio: this.audio,
      appProperty(k) { const v = self.game.attrs.get(k); return v === undefined ? null : v; },
      exit() { self.exit(); },
      openUrl(url) { if (self.opts.onOpenUrl) self.opts.onOpenUrl(url); },
      onStarted() { if (self.opts.onStarted) self.opts.onStarted(); },
      getText(o) { return self.getText(o); },
    };
  }

  threadDied(t, err) {
    if (!err) return;
    const msg = err.cls ? this.vm.throwableToString(err) : String(err && err.message || err);
    if (t === this.mainThread || !(err.cls)) {
      this.fail(msg);
      return;
    }
    // A game thread died. Many games go on without it, so only report it when the screen stops too.
    const frames = this.framesPresented || 0;
    setTimeout(() => {
      if (this.running && !this.vm.paused && (this.framesPresented || 0) === frames && (!this.current || this.isCanvas(this.current))) this.fail(msg);
    }, 4000);
  }

  // Reports a game that cannot run, once, with the real reason when it is a missing 3D engine.
  fail(msg) {
    if (this.failed) return;
    this.failed = true;
    const missing = [...this.vm.missing];
    const m3d = missing.some(n => /^(javax\/microedition\/m3g|com\/mascotcapsule|com\/jblend\/graphics\/j3d)\//.test(n));
    if (this.opts.onError) this.opts.onError(msg, { needs3d: m3d, missing });
  }

  // A game that has drawn nothing for a long time is stuck: say so instead of leaving a black screen.
  watchStart() {
    let waited = 0;
    this.startWatch = setInterval(() => {
      if (!this.running || this.framesPresented || (this.current && !this.isCanvas(this.current))) { clearInterval(this.startWatch); return; }
      if (this.vm.paused) return;
      waited += 1;
      if (waited >= 30) { clearInterval(this.startWatch); this.fail('O\'yin 30 soniyada ekranga hech narsa chizmadi'); }
    }, 1000);
  }

  // ------------------------------------------------------------ input
  isCanvas(d) { return d && this.vm.isAssignable(d.cls, this.canvasClass); }

  keyDown(code) {
    if (!this.running) return;
    this.audio.unlock();
    const d = this.current;
    if (d && !this.isCanvas(d)) { this.screenKey(code); return; }
    if ((code === KEY.SOFT1 || code === KEY.SOFT2) && this.softCommand(code === KEY.SOFT1 ? 'left' : 'right')) return;
    if (this.heldKeys.has(code)) return;
    this.midp.api.keyPressed(code);
    const timer = setTimeout(() => {
      const iv = setInterval(() => this.midp.api.keyRepeated(code), 110);
      this.heldKeys.set(code, iv);
    }, 450);
    this.heldKeys.set(code, timer);
  }

  keyUp(code) {
    if (!this.running) return;
    const h = this.heldKeys.get(code);
    if (h === undefined) return;
    clearTimeout(h); clearInterval(h);
    this.heldKeys.delete(code);
    this.midp.api.keyReleased(code);
  }

  releaseAllKeys() { for (const k of [...this.heldKeys.keys()]) this.keyUp(k); }

  // true when the game's own Canvas subclass handles touch (overrides pointerPressed/Released with real code)
  wantsPointer() {
    const d = this.current;
    if (!this.running || !this.isCanvas(d)) return false;
    for (let c = d.cls; c && c !== this.canvasClass; c = c.super) {
      for (const k of ['pointerPressed(II)V', 'pointerReleased(II)V']) {
        const m = c.methods.get(k);
        if (m && m.code && m.code.length > 1) return true; // a lone "return" is an empty override
      }
    }
    return false;
  }

  pointer(type, x, y) {
    if (!this.running || !this.isCanvas(this.current)) return;
    this.audio.unlock();
    const t = type === 'down' ? EV.POINTER_PRESSED : type === 'up' ? EV.POINTER_RELEASED : EV.POINTER_DRAGGED;
    this.midp.api.pointer(t, Math.max(0, Math.min(this.width - 1, x | 0)), Math.max(0, Math.min(this.height - 1, y | 0)));
  }

  // -------------------------------------------------- displayables
  F(obj, cls, name) { return this.midp.api.field(obj, cls, name); }
  vector(v) {
    if (!v) return [];
    const data = this.F(v, 'java/util/Vector', 'elementData');
    const n = this.F(v, 'java/util/Vector', 'elementCount');
    return Array.from({ length: n }, (_, i) => data[i]);
  }
  commandsOf(d) { return d ? this.vector(this.F(d, 'javax/microedition/lcdui/Displayable', 'commands')) : []; }
  cmdInfo(c) {
    return { obj: c, label: this.F(c, 'javax/microedition/lcdui/Command', 'label'), type: this.F(c, 'javax/microedition/lcdui/Command', 'type') };
  }

  setCurrent(d) {
    this.current = d;
    this.focusIndex = 0;
    const isC = this.isCanvas(d);
    this.overlay.hidden = isC;
    if (!isC) this.renderScreen();
    this.updateSoftKeys();
  }

  softLayout() {
    const d = this.current;
    const cmds = this.commandsOf(d).map(c => this.cmdInfo(c));
    const isNeg = c => c.type === 2 || c.type === 3 || c.type === 6 || c.type === 7;
    let left = null, right = null, menu = [];
    if (d && this.vm.isAssignable(d.cls, this.screenClasses.alert) && cmds.length === 0) {
      right = { label: 'OK', dismiss: true };
    } else if (cmds.length === 1) {
      if (isNeg(cmds[0])) right = cmds[0]; else left = cmds[0];
    } else if (cmds.length === 2) {
      const neg = cmds.find(isNeg);
      if (neg) { right = neg; left = cmds.find(c => c !== neg); } else { left = cmds[0]; right = cmds[1]; }
    } else if (cmds.length > 2) {
      right = cmds.find(isNeg) || null;
      menu = cmds.filter(c => c !== right);
      left = { label: 'Menyu', menu };
    }
    if (d && this.vm.isAssignable(d.cls, this.screenClasses.list)) {
      const type = this.F(this.F(d, 'javax/microedition/lcdui/List', 'cs'), 'javax/microedition/lcdui/ChoiceSupport', 'type');
      if (type === 3 && !left) left = { label: 'Tanlash', select: true };
    }
    return { left, right, any: cmds.length > 0 };
  }

  updateSoftKeys() {
    const l = this.softLayout();
    this.soft = l;
    if (this.opts.onSoftKeys) this.opts.onSoftKeys(l.left ? l.left.label : '', l.right ? l.right.label : '');
  }

  // Returns true if the soft key was consumed by a command.
  softCommand(side) {
    const l = this.soft || this.softLayout();
    const c = side === 'left' ? l.left : l.right;
    if (!c) return l.any && !this.isCanvas(this.current);
    if (c.menu) { this.opts.onMenu && this.opts.onMenu(c.menu.map(x => x.label), i => this.midp.api.command(c.menu[i].obj)); return true; }
    if (c.dismiss) { this.midp.api.command(this.vm.loadClass('javax/microedition/lcdui/Alert').sv[this.vm.staticRef('javax/microedition/lcdui/Alert', 'DISMISS_COMMAND').slot]); return true; }
    if (c.select) { this.midp.api.listSelect(this.focusIndex); return true; }
    this.midp.api.command(c.obj);
    return true;
  }

  getText(o) {
    if (o === null) {
      const el = this.overlay.querySelector('[data-active-input]');
      return el ? el.value : null;
    }
    if (o === this.current) {
      const ta = this.overlay.querySelector('textarea');
      return ta ? ta.value : null;
    }
    return null;
  }

  // Render List / Form / Alert / TextBox as HTML
  renderScreen() {
    const d = this.current;
    const ov = this.overlay;
    const active = document.activeElement;
    if (active && ov.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      // do not rebuild while the user is typing
      return;
    }
    ov.innerHTML = '';
    if (!d) return;
    const D = 'javax/microedition/lcdui/Displayable';
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const title = this.F(d, D, 'title');
    if (title) ov.appendChild(el('div', 'hl-title', title));
    const ticker = this.F(d, D, 'ticker');
    if (ticker) { const tk = el('div', 'hl-ticker'); tk.appendChild(el('span', null, this.F(ticker, 'javax/microedition/lcdui/Ticker', 'text'))); ov.appendChild(tk); }
    const body = el('div', 'hl-body');
    ov.appendChild(body);
    const imgEl = (img) => {
      if (!img) return null;
      const c = img.$canvas;
      const i = el('img', 'hl-img');
      try { i.src = c.toDataURL(); } catch (e) { return null; }
      i.style.width = c.width + 'px';
      return i;
    };
    const SC = this.screenClasses;
    if (this.vm.isAssignable(d.cls, SC.list)) {
      const cs = this.F(d, 'javax/microedition/lcdui/List', 'cs');
      const CSN = 'javax/microedition/lcdui/ChoiceSupport';
      const type = this.F(cs, CSN, 'type');
      const strings = this.vector(this.F(cs, CSN, 'strings'));
      const images = this.vector(this.F(cs, CSN, 'images'));
      const selected = this.vector(this.F(cs, CSN, 'selected'));
      const selIdx = this.F(cs, CSN, 'selectedIndex');
      if (this.focusIndex === 0 && selIdx > 0) this.focusIndex = selIdx;
      const BOOL = 'java/lang/Boolean';
      strings.forEach((s, i) => {
        const row = el('button', 'hl-item' + (i === this.focusIndex ? ' focus' : ''));
        if (type !== 3) {
          const on = type === 2 ? this.F(selected[i], BOOL, 'value') : i === selIdx;
          row.appendChild(el('span', 'hl-mark ' + (type === 2 ? 'check' : 'radio') + (on ? ' on' : '')));
        }
        const im = images[i] && images[i].$canvas ? imgEl(images[i]) : null;
        if (im) row.appendChild(im);
        row.appendChild(el('span', null, s));
        row.onclick = () => { this.focusIndex = i; this.audio.unlock(); this.midp.api.listSelect(i); };
        body.appendChild(row);
      });
    } else if (this.vm.isAssignable(d.cls, SC.form)) {
      const items = this.vector(this.F(d, 'javax/microedition/lcdui/Form', 'items'));
      for (const it of items) body.appendChild(this.renderItem(it, el, imgEl));
    } else if (this.vm.isAssignable(d.cls, SC.alert)) {
      const A = 'javax/microedition/lcdui/Alert';
      const box = el('div', 'hl-alert');
      const im = imgEl(this.F(d, A, 'image'));
      if (im) box.appendChild(im);
      const txt = this.F(d, A, 'text');
      if (txt) box.appendChild(el('div', 'hl-text', txt));
      body.appendChild(box);
    } else if (this.vm.isAssignable(d.cls, SC.textbox)) {
      const T = 'javax/microedition/lcdui/TextBox';
      const ta = el('textarea', 'hl-input');
      ta.value = this.F(d, T, 'text') || '';
      const max = this.F(d, T, 'maxSize');
      if (max > 0) ta.maxLength = max;
      ta.rows = 5;
      ta.oninput = () => { d.f[this.vm.fieldSlot(T, 'text')] = ta.value; };
      body.appendChild(ta);
    } else {
      body.appendChild(el('div', 'hl-text', '(' + d.cls.javaName + ')'));
    }
  }

  renderItem(it, el, imgEl) {
    const vm = this.vm;
    const I = 'javax/microedition/lcdui/Item';
    const wrap = el('div', 'hl-field');
    const label = this.F(it, I, 'label');
    if (label) wrap.appendChild(el('div', 'hl-label', label));
    const is = (n) => vm.isAssignable(it.cls, vm.loadClass('javax/microedition/lcdui/' + n));
    if (is('StringItem')) {
      const txt = this.F(it, 'javax/microedition/lcdui/StringItem', 'text');
      const mode = this.F(it, 'javax/microedition/lcdui/StringItem', 'appearance');
      if (mode === 2 || mode === 1 || this.F(it, I, 'defaultCommand')) {
        const b = el('button', 'hl-btn', txt || '');
        b.onclick = () => this.midp.api.postEvent(EV.ITEM_COMMAND, 0, 0, it);
        wrap.appendChild(b);
      } else if (txt) wrap.appendChild(el('div', 'hl-text', txt));
    } else if (is('ImageItem')) {
      const im = imgEl(this.F(it, 'javax/microedition/lcdui/ImageItem', 'image'));
      if (im) wrap.appendChild(im);
    } else if (is('TextField')) {
      const T = 'javax/microedition/lcdui/TextField';
      const inp = el('input', 'hl-input');
      const cons = this.F(it, T, 'constraints');
      inp.type = (cons & 0x10000) ? 'password' : ((cons & 0xffff) === 2 || (cons & 0xffff) === 5) ? 'number' : 'text';
      inp.value = this.F(it, T, 'text') || '';
      const max = this.F(it, T, 'maxSize');
      if (max > 0) inp.maxLength = max;
      inp.onfocus = () => { this.overlay.querySelectorAll('[data-active-input]').forEach(e => e.removeAttribute('data-active-input')); inp.setAttribute('data-active-input', '1'); };
      inp.oninput = () => { it.f[vm.fieldSlot(T, 'text')] = inp.value; };
      inp.onchange = () => this.midp.api.itemState(it, 0, 0);
      wrap.appendChild(inp);
    } else if (is('Gauge')) {
      const G = 'javax/microedition/lcdui/Gauge';
      const max = this.F(it, G, 'max'), val = this.F(it, G, 'value');
      if (this.F(it, G, 'interactive')) {
        const r = el('input', 'hl-range');
        r.type = 'range'; r.min = 0; r.max = Math.max(1, max); r.value = val;
        r.onchange = () => this.midp.api.itemState(it, +r.value, 0);
        wrap.appendChild(r);
      } else {
        const bar = el('div', 'hl-gauge');
        const fill = el('div');
        fill.style.width = (max > 0 ? Math.min(100, val * 100 / max) : 50) + '%';
        bar.appendChild(fill);
        wrap.appendChild(bar);
      }
    } else if (is('ChoiceGroup')) {
      const cs = this.F(it, 'javax/microedition/lcdui/ChoiceGroup', 'cs');
      const CSN = 'javax/microedition/lcdui/ChoiceSupport';
      const type = this.F(cs, CSN, 'type');
      const strings = this.vector(this.F(cs, CSN, 'strings'));
      const selected = this.vector(this.F(cs, CSN, 'selected'));
      const selIdx = this.F(cs, CSN, 'selectedIndex');
      strings.forEach((s, i) => {
        const on = type === 2 ? this.F(selected[i], 'java/lang/Boolean', 'value') : i === selIdx;
        const row = el('button', 'hl-item');
        row.appendChild(el('span', 'hl-mark ' + (type === 2 ? 'check' : 'radio') + (on ? ' on' : '')));
        row.appendChild(el('span', null, s));
        row.onclick = () => this.midp.api.itemState(it, i, 0);
        wrap.appendChild(row);
      });
    } else if (is('Spacer')) {
      wrap.style.height = Math.max(2, this.F(it, 'javax/microedition/lcdui/Spacer', 'h')) + 'px';
    } else {
      wrap.appendChild(el('div', 'hl-text', ''));
    }
    return wrap;
  }

  screenKey(code) {
    const d = this.current;
    if (code === KEY.SOFT1 || code === KEY.SOFT2) { this.softCommand(code === KEY.SOFT1 ? 'left' : 'right'); return; }
    if (this.vm.isAssignable(d.cls, this.screenClasses.list)) {
      const rows = this.overlay.querySelectorAll('.hl-item');
      if (!rows.length) return;
      if (code === KEY.UP || code === KEY.NUM2) this.focusIndex = (this.focusIndex - 1 + rows.length) % rows.length;
      else if (code === KEY.DOWN || code === KEY.NUM8) this.focusIndex = (this.focusIndex + 1) % rows.length;
      else if (code === KEY.FIRE || code === KEY.NUM5) { this.midp.api.listSelect(this.focusIndex); return; }
      rows.forEach((r, i) => r.classList.toggle('focus', i === this.focusIndex));
      rows[this.focusIndex].scrollIntoView({ block: 'nearest' });
    } else if (code === KEY.FIRE) {
      const l = this.soft || this.softLayout();
      if (l.left) this.softCommand('left'); else if (l.right) this.softCommand('right');
    } else if (code === KEY.UP || code === KEY.DOWN) {
      const body = this.overlay.querySelector('.hl-body');
      if (body) body.scrollTop += code === KEY.UP ? -40 : 40;
    }
  }

  // ------------------------------------------------------- lifecycle
  pause() {
    if (!this.vm || this.paused) return;
    this.paused = true;
    this.releaseAllKeys();
    this.midp.api.pause();
    this.audio.suspend();
    setTimeout(() => { if (this.paused) this.vm.pause(); }, 100);
  }

  resume() {
    if (!this.vm || !this.paused) return;
    this.paused = false;
    this.vm.resume();
    this.audio.resume();
    this.midp.api.resume();
  }

  exit() {
    if (!this.running) return;
    this.destroy();
    if (this.opts.onExit) this.opts.onExit();
  }

  destroy() {
    this.running = false;
    this.releaseAllKeys();
    if (this.opts.rms) this.opts.rms.flush();
    if (this.vm) this.vm.stop();
    this.audio.stopAll();
  }
}
