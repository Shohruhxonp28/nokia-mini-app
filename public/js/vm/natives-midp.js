// Native methods for MIDP 2.0 (lcdui, lcdui.game, rms, media, midlet) and Nokia UI API.
import { JObject, Async, CallJava } from './jvm.js';

export const EV = {
  KEY_PRESSED: 1, KEY_RELEASED: 2, KEY_REPEATED: 3, POINTER_PRESSED: 4, POINTER_RELEASED: 5, POINTER_DRAGGED: 6,
  PAINT: 7, COMMAND: 8, SERIAL: 9, SHOW: 10, HIDE: 11, ITEM_COMMAND: 12, ITEM_STATE: 13, PLAYER: 14, ALERT_DONE: 15,
  PAUSE: 16, RESUME: 17, SIZE: 18, LIST_SELECT: 19,
};

const HCENTER = 1, VCENTER = 2, RIGHT = 8, BOTTOM = 32, BASELINE = 64;

// transform matrices for Sprite.TRANS_* values: [a, b, c, d] with x' = a*x + c*y, y' = b*x + d*y
const TRANS = {
  0: [1, 0, 0, 1], 1: [1, 0, 0, -1], 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1],
  4: [0, 1, 1, 0], 5: [0, 1, -1, 0], 6: [0, -1, 1, 0], 7: [0, -1, -1, 0],
};

function cssColor(rgb, alpha) {
  if (alpha === undefined || alpha >= 255) return '#' + (rgb & 0xffffff).toString(16).padStart(6, '0');
  return `rgba(${(rgb >> 16) & 255},${(rgb >> 8) & 255},${rgb & 255},${(alpha / 255).toFixed(3)})`;
}

export function midpNatives(vm, host) {
  const slots = new Map();
  const F = (cls, name) => {
    const k = cls + '.' + name;
    let s = slots.get(k);
    if (s === undefined) { s = vm.fieldSlot(cls, name); slots.set(k, s); }
    return s;
  };
  const NPE = () => vm.throwNew('java/lang/NullPointerException');
  const IAE = (m) => vm.throwNew('java/lang/IllegalArgumentException', m || null);
  const IMG = 'javax/microedition/lcdui/Image';
  const FONT = 'javax/microedition/lcdui/Font';
  const CANVAS = 'javax/microedition/lcdui/Canvas';

  // ------------------------------------------------------------- events
  const events = [];
  let repaintPending = false;
  let repaintWaiters = [];
  let eventWaiter = null;
  let eventThread = null;
  let lastEventObj = null;

  let lastSerialPaint = 0, frameTimer = false;
  function takeEvent(args) {
    // repaint + callSerially loops have no delay of their own: hold them to about 60 frames a second
    if (repaintPending && events.length && events[0].type === EV.SERIAL) {
      const now = performance.now(), left = 16 - (now - lastSerialPaint);
      if (left > 1) {
        if (!frameTimer) { frameTimer = true; vm.setTimer(() => { frameTimer = false; wakeEvents(); }, left); }
        return 0;
      }
      lastSerialPaint = now;
    }
    // A pending repaint goes before callSerially() work (MIDP: "after the current repaint cycle").
    // Games that re-post themselves with callSerially every frame would otherwise never be painted.
    if (events.length && !(repaintPending && events[0].type === EV.SERIAL)) {
      const e = events.shift();
      args[0] = e.a; args[1] = e.b;
      lastEventObj = e.o;
      return e.type;
    }
    if (repaintPending) {
      repaintPending = false;
      lastEventObj = null;
      return EV.PAINT;
    }
    return 0;
  }
  // A phone needs 15-30 ms to put a frame on the screen, and many games rely on that as their only delay.
  // Without it they would run at hundreds of frames a second (and drain the battery): allow 60, with short bursts.
  let frameDue = 0;
  function pace() {
    const now = performance.now();
    frameDue = Math.max(frameDue + 1000 / 60, now - 50);
    const left = frameDue - now;
    return left > 1 ? new Async(new Promise(r => vm.setTimer(r, left))) : undefined;
  }
  function wakeEvents() {
    if (eventWaiter) {
      const w = eventWaiter;
      eventWaiter = null;
      w();
    }
  }
  function postEvent(type, a, b, o) {
    // coalesce pointer drags
    if (type === EV.POINTER_DRAGGED && events.length && events[events.length - 1].type === EV.POINTER_DRAGGED) {
      const e = events[events.length - 1]; e.a = a; e.b = b; return;
    }
    events.push({ type, a: a | 0, b: b | 0, o: o === undefined ? null : o });
    wakeEvents();
  }
  function requestRepaint() {
    repaintPending = true;
    wakeEvents();
  }

  // ------------------------------------------------------------ graphics
  function newGraphics(canvas, imgObj) {
    const g = new JObject(vm.loadClass('javax/microedition/lcdui/Graphics'));
    g.f[F('javax/microedition/lcdui/Graphics', 'target')] = imgObj || null;
    const ctx = canvas.$ctx || (canvas.$ctx = canvas.getContext('2d'));
    if (!ctx.$init) { ctx.imageSmoothingEnabled = false; ctx.save(); ctx.$init = true; }
    g.$g = { canvas, ctx, tx: 0, ty: 0, color: 0, alpha: 255, css: '#000000', font: null, fontCss: '', fontObj: null,
      cx: 0, cy: 0, cw: canvas.width, ch: canvas.height, stroke: 0, dirty: true };
    setFont(g.$g, defaultFont());
    return g;
  }
  function resetGraphics(gs) {
    gs.tx = 0; gs.ty = 0; gs.color = 0; gs.alpha = 255; gs.css = '#000000';
    gs.cx = 0; gs.cy = 0; gs.cw = gs.canvas.width; gs.ch = gs.canvas.height; gs.stroke = 0;
    setFont(gs, defaultFont());
    gs.dirty = true;
  }
  function apply(gs) {
    const ctx = gs.ctx;
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(gs.cx, gs.cy, gs.cw, gs.ch);
    ctx.clip();
    ctx.fillStyle = gs.css;
    ctx.strokeStyle = gs.css;
    ctx.font = gs.fontCss;
    ctx.imageSmoothingEnabled = false;
    ctx.$owner = gs;
    gs.dirty = false;
  }
  function prep(gs) {
    if (gs.ctx.$owner !== gs || gs.dirty) apply(gs);
    gs.canvas.$ver = (gs.canvas.$ver || 0) + 1;
    return gs.ctx;
  }
  function G(g) { if (g === null) throw NPE(); return g.$g; }

  let defFont = null;
  function defaultFont() {
    if (!defFont) defFont = makeFont(0, 0, 0);
    return defFont;
  }
  const measureCtx = (() => { const c = host.createCanvas(4, 4); return c.getContext('2d'); })();
  function fontPx(size) {
    const w = host.width;
    const table = w <= 132 ? [9, 11, 13] : w <= 180 ? [11, 13, 15] : w <= 260 ? [13, 15, 18] : [16, 19, 23];
    return size === 8 ? table[0] : size === 16 ? table[2] : table[1];
  }
  function initFont(f) {
    const face = f.f[F(FONT, 'face')], style = f.f[F(FONT, 'style')], size = f.f[F(FONT, 'size')];
    const px = fontPx(size);
    const fam = face === 32 ? '"Courier New", monospace' : 'Arial, "Helvetica Neue", sans-serif';
    const css = ((style & 2) ? 'italic ' : '') + ((style & 1) ? 'bold ' : '') + px + 'px ' + fam;
    measureCtx.font = css;
    const m = measureCtx.measureText('Mgjy');
    const asc = Math.ceil(m.fontBoundingBoxAscent || px * 0.92);
    const desc = Math.ceil(m.fontBoundingBoxDescent || px * 0.26);
    f.$css = css;
    f.$px = px;
    f.$underline = !!(style & 4);
    f.$asc = asc;
    f.$widths = new Map();
    f.f[F(FONT, 'height')] = asc + desc;
    f.f[F(FONT, 'baseline')] = asc;
  }
  function makeFont(face, style, size) {
    const f = new JObject(vm.loadClass(FONT));
    f.f[F(FONT, 'face')] = face; f.f[F(FONT, 'style')] = style; f.f[F(FONT, 'size')] = size;
    initFont(f);
    return f;
  }
  function stringWidth(f, s) {
    let w = f.$widths.get(s);
    if (w === undefined) {
      measureCtx.font = f.$css;
      w = Math.round(measureCtx.measureText(s).width);
      if (f.$widths.size > 2000) f.$widths.clear();
      f.$widths.set(s, w);
    }
    return w;
  }
  function setFont(gs, f) {
    gs.fontObj = f;
    gs.fontCss = f.$css;
    if (gs.ctx.$owner === gs) gs.ctx.font = f.$css;
  }
  function setColor(gs, rgb, alpha) {
    gs.color = rgb & 0xffffff;
    gs.alpha = alpha === undefined ? 255 : alpha;
    gs.css = cssColor(gs.color, gs.alpha);
    if (gs.ctx.$owner === gs) { gs.ctx.fillStyle = gs.css; gs.ctx.strokeStyle = gs.css; }
  }

  function anchorImage(x, y, w, h, anchor) {
    if (anchor & HCENTER) x -= w >> 1; else if (anchor & RIGHT) x -= w;
    if (anchor & VCENTER) y -= h >> 1; else if (anchor & BOTTOM) y -= h;
    return [x, y];
  }

  function line(ctx, x1, y1, x2, y2) {
    ctx.beginPath();
    if (y1 === y2) { ctx.rect(Math.min(x1, x2), y1, Math.abs(x2 - x1) + 1, 1); }
    else if (x1 === x2) { ctx.rect(x1, Math.min(y1, y2), 1, Math.abs(y2 - y1) + 1); }
    else {
      let dx = Math.abs(x2 - x1), sx = x1 < x2 ? 1 : -1, dy = -Math.abs(y2 - y1), sy = y1 < y2 ? 1 : -1, err = dx + dy;
      for (let n = 0; n < 4096; n++) {
        ctx.rect(x1, y1, 1, 1);
        if (x1 === x2 && y1 === y2) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x1 += sx; }
        if (e2 <= dx) { err += dx; y1 += sy; }
      }
    }
    ctx.fill();
  }

  function roundRectPath(ctx, x, y, w, h, aw, ah) {
    const rx = Math.min(Math.abs(aw) / 2, w / 2), ry = Math.min(Math.abs(ah) / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rx, y);
    ctx.lineTo(x + w - rx, y);
    ctx.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
    ctx.lineTo(x + w, y + h - ry);
    ctx.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
    ctx.lineTo(x + rx, y + h);
    ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
    ctx.lineTo(x, y + ry);
    ctx.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, Math.PI * 1.5);
    ctx.closePath();
  }

  function arcPath(ctx, x, y, w, h, sa, aa) {
    const cx = x + w / 2, cy = y + h / 2;
    ctx.beginPath();
    if (Math.abs(aa) >= 360) { ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); return; }
    const a0 = -sa * Math.PI / 180, a1 = -(sa + aa) * Math.PI / 180;
    ctx.ellipse(cx, cy, Math.max(0, w / 2), Math.max(0, h / 2), 0, a0, a1, aa > 0);
  }

  // Draw region of `src` canvas with MIDP transform at (dx,dy) top-left of the transformed result
  function drawRegion(ctx, src, sx, sy, w, h, transform, dx, dy) {
    if (transform === 0) { ctx.drawImage(src, sx, sy, w, h, dx, dy, w, h); return; }
    const m = TRANS[transform];
    if (!m) throw IAE('bad transform');
    // translation so that the transformed rectangle starts at 0,0
    const xs = [0, w * m[0], h * m[2], w * m[0] + h * m[2]];
    const ys = [0, w * m[1], h * m[3], w * m[1] + h * m[3]];
    const ox = -Math.min(...xs), oy = -Math.min(...ys);
    ctx.save();
    ctx.setTransform(m[0], m[1], m[2], m[3], dx + ox, dy + oy);
    ctx.drawImage(src, sx, sy, w, h, 0, 0, w, h);
    ctx.restore();
  }

  // ------------------------------------------------------------- images
  function newImage(canvas, mutable) {
    const o = new JObject(vm.loadClass(IMG));
    o.f[F(IMG, 'width')] = canvas.width;
    o.f[F(IMG, 'height')] = canvas.height;
    o.f[F(IMG, 'mutable')] = mutable ? 1 : 0;
    o.$canvas = canvas;
    return o;
  }
  function blankImage(w, h) { // mutable and white
    const c = host.createCanvas(w, h);
    const ctx = c.$ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    return newImage(c, true);
  }
  function imgCanvas(img) { if (img === null) throw NPE(); return img.$canvas; }
  function pixelsOf(canvas) {
    // cached ARGB pixels of a canvas (invalidated by drawing)
    if (canvas.$pix && canvas.$pixVer === canvas.$ver) return canvas.$pix;
    const ctx = canvas.$ctx || (canvas.$ctx = canvas.getContext('2d'));
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const n = canvas.width * canvas.height;
    const p = new Int32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) p[i] = (d[j + 3] << 24) | (d[j] << 16) | (d[j + 1] << 8) | d[j + 2];
    canvas.$pix = p;
    canvas.$pixVer = canvas.$ver;
    return p;
  }
  let tmpCanvas = null;
  function tempCanvas(w, h) {
    if (!tmpCanvas || tmpCanvas.width < w || tmpCanvas.height < h) {
      tmpCanvas = host.createCanvas(Math.max(w, tmpCanvas ? tmpCanvas.width : 0), Math.max(h, tmpCanvas ? tmpCanvas.height : 0));
      tmpCanvas.$ctx = tmpCanvas.getContext('2d');
    }
    return tmpCanvas;
  }
  // put ARGB ints (as a function i -> argb) to a temp canvas and return it
  function argbToCanvas(w, h, get) {
    const c = tempCanvas(w, h);
    const id = c.$ctx.createImageData(w, h);
    const d = id.data;
    for (let i = 0, j = 0; i < w * h; i++, j += 4) {
      const p = get(i);
      d[j] = (p >> 16) & 255; d[j + 1] = (p >> 8) & 255; d[j + 2] = p & 255; d[j + 3] = (p >>> 24) & 255;
    }
    c.$ctx.putImageData(id, 0, 0);
    return c;
  }

  function decodeToImage(bytes) {
    return host.decodeImage(bytes).then(c => c ? newImage(c, false) : null);
  }

  // Nokia DirectGraphics manipulation -> MIDP transform
  function nokiaTransform(manip) {
    const fh = (manip & 0x2000) ? -1 : 1, fv = (manip & 0x4000) ? -1 : 1;
    const rot = ((manip & 0x1fff) % 360 + 360) % 360;
    // rotate counter-clockwise on screen (y down): ccw 90 == MIDP ROT270
    let a = fh, b = 0, c = 0, d = fv;
    const steps = rot / 90;
    for (let i = 0; i < steps; i++) { const na = b, nb = -a, nc = d, nd = -c; a = na; b = nb; c = nc; d = nd; }
    for (const k of Object.keys(TRANS)) {
      const m = TRANS[k];
      if (m[0] === a && m[1] === b && m[2] === c && m[3] === d) return +k;
    }
    return 0;
  }

  function shortToArgb(p, format, trans) {
    switch (format) {
      case 4444: { const a = (p >> 12) & 15; return (((trans ? a : 15) * 17) << 24) | ((((p >> 8) & 15) * 17) << 16) | ((((p >> 4) & 15) * 17) << 8) | ((p & 15) * 17); }
      case 444: return (0xff << 24) | ((((p >> 8) & 15) * 17) << 16) | ((((p >> 4) & 15) * 17) << 8) | ((p & 15) * 17);
      case 565: return (0xff << 24) | ((((p >> 11) & 31) * 255 / 31 | 0) << 16) | ((((p >> 5) & 63) * 255 / 63 | 0) << 8) | ((p & 31) * 255 / 31 | 0);
      case 555: return (0xff << 24) | ((((p >> 10) & 31) * 255 / 31 | 0) << 16) | ((((p >> 5) & 31) * 255 / 31 | 0) << 8) | ((p & 31) * 255 / 31 | 0);
      case 1555: return ((trans && !(p & 0x8000)) ? 0 : 0xff << 24) | ((((p >> 10) & 31) * 255 / 31 | 0) << 16) | ((((p >> 5) & 31) * 255 / 31 | 0) << 8) | ((p & 31) * 255 / 31 | 0);
      default: return p;
    }
  }
  function argbToShort(p, format) {
    const a = (p >>> 24) & 255, r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
    switch (format) {
      case 4444: return (((a >> 4) << 12) | ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) << 16 >> 16;
      case 444: return ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      case 565: return (((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)) << 16 >> 16;
      case 555: return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      case 1555: return ((a > 127 ? 0x8000 : 0) | ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)) << 16 >> 16;
      default: return p;
    }
  }
  function drawPixelsCanvas(gs, c, x, y, w, h, manip) {
    const ctx = prep(gs);
    const t = manip ? nokiaTransform(manip) : 0;
    const tw = (t >= 4) ? h : w, th = (t >= 4) ? w : h;
    void tw; void th;
    drawRegion(ctx, c, 0, 0, w, h, t, x + gs.tx, y + gs.ty);
  }

  // RMS helpers
  const rms = host.rms;
  const bytesOf = (a, off, len) => new Uint8Array(a.buffer, a.byteOffset + off, len).slice();

  // media
  const players = new Map();

  const n = {
    // ---------------------------------------------------- MIDlet
    'javax/microedition/midlet/MIDlet.getAppProperty(Ljava/lang/String;)Ljava/lang/String;': (t, self, k) => {
      const v = host.appProperty(k);
      if (v !== undefined && v !== null) return v;
      return k === 'URL-OPERATOR' || k === 'URL-SUPPORT' ? '0' : null; // Gameloft: normally in the .jad, read without a null check
    },
    'javax/microedition/midlet/MIDlet.exit0()V': (t) => { host.exit(); t.state = 'waiting'; },
    'javax/microedition/midlet/MIDlet.platformRequest0(Ljava/lang/String;)Z': (t, url) => { host.openUrl(url); return false; },
    'javax/microedition/midlet/MIDlet.started0()V': () => host.onStarted(),

    // ---------------------------------------------------- Display
    'javax/microedition/lcdui/Display.setCurrent0(Ljavax/microedition/lcdui/Displayable;)V': (t, d) => host.setCurrent(d),
    'javax/microedition/lcdui/Display.vibrate0(I)V': (t, ms) => host.vibrate(ms),
    'javax/microedition/lcdui/Display.postEvent(IIILjava/lang/Object;)V': (t, type, a, b, o) => postEvent(type, a, b, o),
    'javax/microedition/lcdui/Display.requestRepaint(IIII)V': () => requestRepaint(),
    'javax/microedition/lcdui/Display.isEventThread()Z': (t) => t === eventThread,
    'javax/microedition/lcdui/Display.waitRepaint()V': () => {
      if (!repaintPending) return;
      return new Async(new Promise(res => repaintWaiters.push(res)));
    },
    'javax/microedition/lcdui/Display.takeRepaint()Z': () => { const r = repaintPending; repaintPending = false; return r; },
    'javax/microedition/lcdui/Display.nextEvent([I)I': (t, args) => {
      eventThread = t;
      const type = takeEvent(args);
      if (type) return type;
      return new Async(new Promise(res => { eventWaiter = () => res(takeEvent(args)); }));
    },
    'javax/microedition/lcdui/Display.eventObject()Ljava/lang/Object;': () => lastEventObj,
    'javax/microedition/lcdui/Display.flushScreen()V': () => { host.present(host.screenCanvas); return pace(); },
    'javax/microedition/lcdui/Display.paintDone()V': () => {
      if (repaintWaiters.length) { const w = repaintWaiters; repaintWaiters = []; for (const r of w) r(); }
    },
    'javax/microedition/lcdui/Display.commandsChanged(Ljavax/microedition/lcdui/Displayable;)V': (t, d) => host.commandsChanged(d),
    'javax/microedition/lcdui/Display.screenChanged(Ljavax/microedition/lcdui/Displayable;)V': (t, d) => host.screenChanged(d),
    'javax/microedition/lcdui/Display.screenWidth()I': () => host.width,
    'javax/microedition/lcdui/Display.screenHeight()I': () => host.height,
    'javax/microedition/lcdui/Alert.timer0(Ljavax/microedition/lcdui/Alert;I)V': (t, a, ms) => {
      vm.setTimer(() => postEvent(EV.ALERT_DONE, 0, 0, a), Math.max(ms, 300));
    },
    'javax/microedition/lcdui/TextBox.uiText()Ljava/lang/String;': () => host.getText(null),
    'javax/microedition/lcdui/TextBox.uiTextFor(Ljava/lang/Object;)Ljava/lang/String;': (t, o) => host.getText(o),

    // ---------------------------------------------------- Graphics
    'javax/microedition/lcdui/Graphics.forScreen()Ljavax/microedition/lcdui/Graphics;': () => newGraphics(host.screenCanvas, null),
    'javax/microedition/lcdui/Graphics.forImage(Ljavax/microedition/lcdui/Image;)Ljavax/microedition/lcdui/Graphics;': (t, img) => newGraphics(imgCanvas(img), img),
    'javax/microedition/lcdui/Graphics.reset()V': (t, g) => resetGraphics(G(g)),
    'javax/microedition/lcdui/Graphics.translate(II)V': (t, g, x, y) => { const s = G(g); s.tx += x; s.ty += y; },
    'javax/microedition/lcdui/Graphics.getTranslateX()I': (t, g) => G(g).tx,
    'javax/microedition/lcdui/Graphics.getTranslateY()I': (t, g) => G(g).ty,
    'javax/microedition/lcdui/Graphics.getColor()I': (t, g) => G(g).color,
    'javax/microedition/lcdui/Graphics.setColor(I)V': (t, g, rgb) => setColor(G(g), rgb),
    'javax/microedition/lcdui/Graphics.getFont()Ljavax/microedition/lcdui/Font;': (t, g) => G(g).fontObj,
    'javax/microedition/lcdui/Graphics.setFont(Ljavax/microedition/lcdui/Font;)V': (t, g, f) => setFont(G(g), f === null ? defaultFont() : f),
    'javax/microedition/lcdui/Graphics.setStrokeStyle(I)V': (t, g, s) => { if (s !== 0 && s !== 1) throw IAE(); G(g).stroke = s; },
    'javax/microedition/lcdui/Graphics.getStrokeStyle()I': (t, g) => G(g).stroke,
    'javax/microedition/lcdui/Graphics.getClipX()I': (t, g) => { const s = G(g); return s.cx - s.tx; },
    'javax/microedition/lcdui/Graphics.getClipY()I': (t, g) => { const s = G(g); return s.cy - s.ty; },
    'javax/microedition/lcdui/Graphics.getClipWidth()I': (t, g) => G(g).cw,
    'javax/microedition/lcdui/Graphics.getClipHeight()I': (t, g) => G(g).ch,
    'javax/microedition/lcdui/Graphics.clipRect(IIII)V': (t, g, x, y, w, h) => {
      const s = G(g);
      const x1 = Math.max(s.cx, x + s.tx), y1 = Math.max(s.cy, y + s.ty);
      const x2 = Math.min(s.cx + s.cw, x + s.tx + w), y2 = Math.min(s.cy + s.ch, y + s.ty + h);
      s.cx = x1; s.cy = y1; s.cw = Math.max(0, x2 - x1); s.ch = Math.max(0, y2 - y1);
      s.dirty = true;
    },
    'javax/microedition/lcdui/Graphics.setClip(IIII)V': (t, g, x, y, w, h) => {
      const s = G(g);
      const W = s.canvas.width, H = s.canvas.height;
      const x1 = Math.max(0, x + s.tx), y1 = Math.max(0, y + s.ty);
      const x2 = Math.min(W, x + s.tx + Math.max(0, w)), y2 = Math.min(H, y + s.ty + Math.max(0, h));
      s.cx = x1; s.cy = y1; s.cw = Math.max(0, x2 - x1); s.ch = Math.max(0, y2 - y1);
      s.dirty = true;
    },
    'javax/microedition/lcdui/Graphics.drawLine(IIII)V': (t, g, x1, y1, x2, y2) => {
      const s = G(g); const ctx = prep(s);
      line(ctx, x1 + s.tx, y1 + s.ty, x2 + s.tx, y2 + s.ty);
    },
    'javax/microedition/lcdui/Graphics.fillRect(IIII)V': (t, g, x, y, w, h) => {
      if (w <= 0 || h <= 0) return;
      const s = G(g); prep(s).fillRect(x + s.tx, y + s.ty, w, h);
    },
    'javax/microedition/lcdui/Graphics.drawRect(IIII)V': (t, g, x, y, w, h) => {
      if (w < 0 || h < 0) return;
      const s = G(g); const ctx = prep(s);
      x += s.tx; y += s.ty;
      if (w === 0 || h === 0) { ctx.fillRect(x, y, w + 1, h + 1); return; }
      ctx.beginPath();
      ctx.rect(x, y, w + 1, 1); ctx.rect(x, y + h, w + 1, 1);
      ctx.rect(x, y + 1, 1, h - 1); ctx.rect(x + w, y + 1, 1, h - 1);
      ctx.fill();
    },
    'javax/microedition/lcdui/Graphics.drawRoundRect(IIIIII)V': (t, g, x, y, w, h, aw, ah) => {
      if (w < 0 || h < 0) return;
      const s = G(g); const ctx = prep(s);
      roundRectPath(ctx, x + s.tx + 0.5, y + s.ty + 0.5, w, h, aw, ah);
      ctx.lineWidth = 1; ctx.stroke();
    },
    'javax/microedition/lcdui/Graphics.fillRoundRect(IIIIII)V': (t, g, x, y, w, h, aw, ah) => {
      if (w <= 0 || h <= 0) return;
      const s = G(g); const ctx = prep(s);
      roundRectPath(ctx, x + s.tx, y + s.ty, w, h, aw, ah);
      ctx.fill();
    },
    'javax/microedition/lcdui/Graphics.fillArc(IIIIII)V': (t, g, x, y, w, h, sa, aa) => {
      if (w <= 0 || h <= 0 || aa === 0) return;
      const s = G(g); const ctx = prep(s);
      const cx = x + s.tx + w / 2, cy = y + s.ty + h / 2;
      arcPath(ctx, x + s.tx, y + s.ty, w, h, sa, aa);
      if (Math.abs(aa) < 360) { ctx.lineTo(cx, cy); ctx.closePath(); }
      ctx.fill();
    },
    'javax/microedition/lcdui/Graphics.drawArc(IIIIII)V': (t, g, x, y, w, h, sa, aa) => {
      if (w < 0 || h < 0 || aa === 0) return;
      const s = G(g); const ctx = prep(s);
      arcPath(ctx, x + s.tx + 0.5, y + s.ty + 0.5, w, h, sa, aa);
      ctx.lineWidth = 1; ctx.stroke();
    },
    'javax/microedition/lcdui/Graphics.fillTriangle(IIIIII)V': (t, g, x1, y1, x2, y2, x3, y3) => {
      const s = G(g); const ctx = prep(s);
      ctx.beginPath();
      ctx.moveTo(x1 + s.tx, y1 + s.ty); ctx.lineTo(x2 + s.tx, y2 + s.ty); ctx.lineTo(x3 + s.tx, y3 + s.ty);
      ctx.closePath(); ctx.fill();
    },
    'javax/microedition/lcdui/Graphics.drawString(Ljava/lang/String;III)V': (t, g, str, x, y, anchor) => {
      if (str === null) throw NPE();
      if (str.length === 0) return;
      const s = G(g); const ctx = prep(s);
      const f = s.fontObj;
      const fh = f.f[F(FONT, 'height')];
      if (anchor === 0) anchor = 16 | 4;
      let w = -1;
      if (anchor & (HCENTER | RIGHT)) {
        w = stringWidth(f, str);
        x -= (anchor & HCENTER) ? (w >> 1) : w;
      }
      let base;
      if (anchor & BASELINE) base = y;
      else if (anchor & BOTTOM) base = y - fh + f.$asc;
      else if (anchor & VCENTER) base = y - (fh >> 1) + f.$asc;
      else base = y + f.$asc;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, x + s.tx, base + s.ty);
      if (f.$underline) {
        if (w < 0) w = stringWidth(f, str);
        ctx.fillRect(x + s.tx, base + s.ty + 1, w, 1);
      }
    },
    'javax/microedition/lcdui/Graphics.drawImage(Ljavax/microedition/lcdui/Image;III)V': (t, g, img, x, y, anchor) => {
      const c = imgCanvas(img);
      const s = G(g);
      const [ax, ay] = anchorImage(x, y, c.width, c.height, anchor);
      prep(s).drawImage(c, ax + s.tx, ay + s.ty);
    },
    'javax/microedition/lcdui/Graphics.drawRegion(Ljavax/microedition/lcdui/Image;IIIIIIII)V': (t, g, img, xs, ys, w, h, tr, xd, yd, anchor) => {
      const c = imgCanvas(img);
      if (w <= 0 || h <= 0) return;
      // clamp the source rectangle to the image
      if (xs < 0) { w += xs; xs = 0; }
      if (ys < 0) { h += ys; ys = 0; }
      if (xs + w > c.width) w = c.width - xs;
      if (ys + h > c.height) h = c.height - ys;
      if (w <= 0 || h <= 0) return;
      const s = G(g);
      const dw = tr >= 4 ? h : w, dh = tr >= 4 ? w : h;
      const [ax, ay] = anchorImage(xd, yd, dw, dh, anchor);
      drawRegion(prep(s), c, xs, ys, w, h, tr, ax + s.tx, ay + s.ty);
    },
    'javax/microedition/lcdui/Graphics.copyArea(IIIIIII)V': (t, g, xs, ys, w, h, xd, yd, anchor) => {
      const s = G(g);
      if (w <= 0 || h <= 0) return;
      const [ax, ay] = anchorImage(xd, yd, w, h, anchor);
      const tc = tempCanvas(w, h);
      tc.$ctx.clearRect(0, 0, w, h);
      tc.$ctx.drawImage(s.canvas, xs + s.tx, ys + s.ty, w, h, 0, 0, w, h);
      prep(s).drawImage(tc, 0, 0, w, h, ax + s.tx, ay + s.ty, w, h);
    },
    'javax/microedition/lcdui/Graphics.drawRGB([IIIIIIIZ)V': (t, g, rgb, off, scan, x, y, w, h, alpha) => {
      if (rgb === null) throw NPE();
      if (w <= 0 || h <= 0) return;
      const s = G(g);
      const c = argbToCanvas(w, h, i => {
        const p = rgb[off + ((i / w) | 0) * scan + (i % w)];
        return alpha ? p : (p | 0xff000000);
      });
      prep(s).drawImage(c, 0, 0, w, h, x + s.tx, y + s.ty, w, h);
    },

    // ---------------------------------------------------- Font
    'javax/microedition/lcdui/Font.init0(Ljavax/microedition/lcdui/Font;)V': (t, f) => initFont(f),
    'javax/microedition/lcdui/Font.charWidth(C)I': (t, f, c) => stringWidth(f, String.fromCharCode(c)),
    'javax/microedition/lcdui/Font.stringWidth(Ljava/lang/String;)I': (t, f, s) => { if (s === null) throw NPE(); return stringWidth(f, s); },

    // ---------------------------------------------------- Image
    'javax/microedition/lcdui/Image.createImage(II)Ljavax/microedition/lcdui/Image;': (t, w, h) => {
      if (w <= 0 || h <= 0) throw IAE();
      return blankImage(w, h);
    },
    'javax/microedition/lcdui/Image.createImage0(Ljava/lang/String;)Ljavax/microedition/lcdui/Image;': (t, name) => {
      const c = host.getImage(name);
      if (c) return newImage(c, false);
      const b = host.getResource(name);
      if (!b) return null;
      return new Async(decodeToImage(b));
    },
    'javax/microedition/lcdui/Image.decode0([BII)Ljavax/microedition/lcdui/Image;': (t, data, off, len) => {
      return new Async(decodeToImage(new Uint8Array(data.buffer, data.byteOffset + off, len).slice()));
    },
    'javax/microedition/lcdui/Image.createImage(Ljavax/microedition/lcdui/Image;IIIII)Ljavax/microedition/lcdui/Image;': (t, src, x, y, w, h, tr) => {
      const sc = imgCanvas(src);
      if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > sc.width || y + h > sc.height) throw IAE();
      const dw = tr >= 4 ? h : w, dh = tr >= 4 ? w : h;
      const c = host.createCanvas(dw, dh);
      const ctx = c.getContext('2d');
      c.$ctx = ctx;
      ctx.imageSmoothingEnabled = false;
      drawRegion(ctx, sc, x, y, w, h, tr, 0, 0);
      return newImage(c, false);
    },
    'javax/microedition/lcdui/Image.createRGBImage([IIIZ)Ljavax/microedition/lcdui/Image;': (t, rgb, w, h, alpha) => {
      if (rgb === null) throw NPE();
      if (w <= 0 || h <= 0) throw IAE();
      if (rgb.length < w * h) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException');
      const c = host.createCanvas(w, h);
      const ctx = c.getContext('2d');
      c.$ctx = ctx;
      const id = ctx.createImageData(w, h);
      const d = id.data;
      for (let i = 0, j = 0; i < w * h; i++, j += 4) {
        const p = rgb[i];
        d[j] = (p >> 16) & 255; d[j + 1] = (p >> 8) & 255; d[j + 2] = p & 255; d[j + 3] = alpha ? (p >>> 24) & 255 : 255;
      }
      ctx.putImageData(id, 0, 0);
      return newImage(c, false);
    },
    'javax/microedition/lcdui/Image.getRGB([IIIIIII)V': (t, img, rgb, off, scan, x, y, w, h) => {
      if (rgb === null) throw NPE();
      const c = imgCanvas(img);
      if (x < 0 || y < 0 || x + w > c.width || y + h > c.height || w < 0 || h < 0) throw IAE('getRGB out of bounds');
      if (Math.abs(scan) < w) throw IAE();
      const p = pixelsOf(c);
      const W = c.width;
      for (let j = 0; j < h; j++) {
        const o = off + j * scan, s = (y + j) * W + x;
        if (o < 0 || o + w > rgb.length) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException');
        for (let i = 0; i < w; i++) rgb[o + i] = p[s + i];
      }
    },

    'javax/microedition/lcdui/Canvas.hasPointerEvents()Z': () => host.touch,
    'javax/microedition/lcdui/Canvas.hasPointerMotionEvents()Z': () => host.touch,

    // ---------------------------------------------------- game
    'javax/microedition/lcdui/game/GameCanvas.getKeyStates0()I': (t, self) => {
      const ks = F(CANVAS, 'keyStates'), lk = F(CANVAS, 'latchedKeys');
      const r = self.f[ks] | self.f[lk];
      self.f[lk] = 0;
      return r;
    },
    'javax/microedition/lcdui/game/GameCanvas.flush0(Ljavax/microedition/lcdui/Image;)V': (t, self, buf) => {
      if (host.isCurrent(self)) host.present(buf.$canvas);
      return pace();
    },
    // The buffer has the size of the screen: some games override getWidth()/getHeight() with fields that are still 0 here.
    'javax/microedition/lcdui/game/GameCanvas.<init>(Z)V': (t, self, suppress) => {
      const GC = 'javax/microedition/lcdui/game/GameCanvas';
      return new CallJava(vm.loadClass(CANVAS).methods.get('<init>()V'), [self], () => {
        self.f[F(GC, 'suppress')] = suppress;
        self.f[F(GC, 'buffer')] = blankImage(host.width, host.height);
      });
    },
    'javax/microedition/lcdui/game/TiledLayer.paint0(Ljavax/microedition/lcdui/Graphics;Ljavax/microedition/lcdui/Image;IIIIIII[I[I)V':
      (t, g, img, x, y, cols, rows, cw, ch, tileCols, cells, anim) => {
        const s = G(g);
        const ctx = prep(s);
        const src = imgCanvas(img);
        const ox = x + s.tx, oy = y + s.ty;
        const c0 = Math.max(0, Math.floor((s.cx - ox) / cw)), c1 = Math.min(cols - 1, Math.floor((s.cx + s.cw - 1 - ox) / cw));
        const r0 = Math.max(0, Math.floor((s.cy - oy) / ch)), r1 = Math.min(rows - 1, Math.floor((s.cy + s.ch - 1 - oy) / ch));
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            let ti = cells[r * cols + c];
            if (ti < 0) ti = anim[-ti - 1];
            if (ti <= 0) continue;
            ti--;
            ctx.drawImage(src, (ti % tileCols) * cw, ((ti / tileCols) | 0) * ch, cw, ch, ox + c * cw, oy + r * ch, cw, ch);
          }
        }
      },

    // ---------------------------------------------------- Nokia UI
    'com/nokia/mid/ui/DirectGraphicsImpl.setARGB0(Ljavax/microedition/lcdui/Graphics;I)V': (t, g, argb) => setColor(G(g), argb, (argb >>> 24) & 255),
    'com/nokia/mid/ui/DirectGraphicsImpl.drawImage0(Ljavax/microedition/lcdui/Graphics;Ljavax/microedition/lcdui/Image;IIII)V': (t, g, img, x, y, anchor, manip) => {
      const c = imgCanvas(img);
      const s = G(g);
      const tr = nokiaTransform(manip);
      const dw = tr >= 4 ? c.height : c.width, dh = tr >= 4 ? c.width : c.height;
      const [ax, ay] = anchorImage(x, y, dw, dh, anchor);
      drawRegion(prep(s), c, 0, 0, c.width, c.height, tr, ax + s.tx, ay + s.ty);
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.poly0(Ljavax/microedition/lcdui/Graphics;[II[IIIIZ)V': (t, g, xp, xo, yp, yo, n, argb, fill) => {
      const s = G(g);
      const oc = s.color, oa = s.alpha;
      setColor(s, argb, (argb >>> 24) & 255);
      const ctx = prep(s);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = xp[xo + i] + s.tx + (fill ? 0 : 0.5), py = yp[yo + i] + s.ty + (fill ? 0 : 0.5);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (fill) ctx.fill(); else { ctx.lineWidth = 1; ctx.stroke(); }
      setColor(s, oc, oa);
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.pixelsI0(Ljavax/microedition/lcdui/Graphics;[IZIIIIIIII)V': (t, g, pix, trans, off, scan, x, y, w, h, manip, format) => {
      if (w <= 0 || h <= 0) return;
      const s = G(g);
      const c = argbToCanvas(w, h, i => {
        const p = pix[off + ((i / w) | 0) * scan + (i % w)];
        return (trans && format === 8888) ? p : (p | 0xff000000);
      });
      drawPixelsCanvas(s, c, x, y, w, h, manip);
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.pixelsS0(Ljavax/microedition/lcdui/Graphics;[SZIIIIIIII)V': (t, g, pix, trans, off, scan, x, y, w, h, manip, format) => {
      if (w <= 0 || h <= 0) return;
      const s = G(g);
      const c = argbToCanvas(w, h, i => shortToArgb(pix[off + ((i / w) | 0) * scan + (i % w)] & 0xffff, format, trans));
      drawPixelsCanvas(s, c, x, y, w, h, manip);
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.pixelsB0(Ljavax/microedition/lcdui/Graphics;[B[BIIIIIIII)V': (t, g, pix, mask, off, scan, x, y, w, h, manip, format) => {
      if (w <= 0 || h <= 0) return;
      const s = G(g);
      const c = argbToCanvas(w, h, i => {
        const px = i % w, py = (i / w) | 0;
        if (format === 1 || format === -1) {
          const bit = off * 8 + py * scan + px;
          const on = (pix[bit >> 3] >> (7 - (bit & 7))) & 1;
          const vis = mask ? (mask[bit >> 3] >> (7 - (bit & 7))) & 1 : 1;
          return vis ? (on ? 0xff000000 : 0xffffffff) : 0;
        }
        if (format === 332) { const p = pix[off + py * scan + px] & 255; return 0xff000000 | (((p >> 5) * 36) << 16) | ((((p >> 2) & 7) * 36) << 8) | ((p & 3) * 85); }
        const v = pix[off + py * scan + px] & 255;
        return 0xff000000 | (v << 16) | (v << 8) | v;
      });
      drawPixelsCanvas(s, c, x, y, w, h, manip);
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.getI0(Ljavax/microedition/lcdui/Graphics;[IIIIIIII)V': (t, g, pix, off, scan, x, y, w, h, format) => {
      const s = G(g);
      const p = pixelsOf(s.canvas), W = s.canvas.width, H = s.canvas.height;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const sx = x + s.tx + i, sy = y + s.ty + j;
        const v = (sx >= 0 && sy >= 0 && sx < W && sy < H) ? p[sy * W + sx] : 0;
        pix[off + j * scan + i] = format === 888 ? (v & 0xffffff) : v;
      }
    },
    'com/nokia/mid/ui/DirectGraphicsImpl.getS0(Ljavax/microedition/lcdui/Graphics;[SIIIIIII)V': (t, g, pix, off, scan, x, y, w, h, format) => {
      const s = G(g);
      const p = pixelsOf(s.canvas), W = s.canvas.width, H = s.canvas.height;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const sx = x + s.tx + i, sy = y + s.ty + j;
        const v = (sx >= 0 && sy >= 0 && sx < W && sy < H) ? p[sy * W + sx] : 0;
        pix[off + j * scan + i] = argbToShort(v, format);
      }
    },
    'com/nokia/mid/ui/DirectUtils.create0(III)Ljavax/microedition/lcdui/Image;': (t, w, h, argb) => {
      if (w <= 0 || h <= 0) throw IAE();
      const c = host.createCanvas(w, h);
      const ctx = c.getContext('2d');
      c.$ctx = ctx;
      ctx.fillStyle = cssColor(argb & 0xffffff, (argb >>> 24) & 255);
      ctx.fillRect(0, 0, w, h);
      return newImage(c, true);
    },
    'com/nokia/mid/ui/DeviceControl.vibra0(I)V': (t, ms) => host.vibrate(ms),

    // ---------------------------------------------------- RMS
    'javax/microedition/rms/RecordStore.listRecordStores()[Ljava/lang/String;': () => {
      const names = rms.list();
      if (!names.length) return null;
      const a = vm.newArray('Ljava/lang/String;', names.length);
      names.forEach((s, i) => { a[i] = s; });
      return a;
    },
    'javax/microedition/rms/RecordStore.exists0(Ljava/lang/String;)Z': (t, name) => rms.exists(name),
    'javax/microedition/rms/RecordStore.create0(Ljava/lang/String;)V': (t, name) => rms.create(name),
    'javax/microedition/rms/RecordStore.delete0(Ljava/lang/String;)V': (t, name) => rms.remove(name),
    'javax/microedition/rms/RecordStore.version0(Ljava/lang/String;)I': (t, name) => rms.get(name).version,
    'javax/microedition/rms/RecordStore.count0(Ljava/lang/String;)I': (t, name) => rms.get(name).records.size,
    'javax/microedition/rms/RecordStore.size0(Ljava/lang/String;)I': (t, name) => { let s = 0; for (const r of rms.get(name).records.values()) s += r.length; return s; },
    'javax/microedition/rms/RecordStore.nextId0(Ljava/lang/String;)I': (t, name) => rms.get(name).nextId,
    'javax/microedition/rms/RecordStore.add0(Ljava/lang/String;[BII)I': (t, name, d, off, len) => {
      const st = rms.get(name);
      const id = st.nextId++;
      st.records.set(id, d === null ? new Uint8Array(0) : bytesOf(d, off, len));
      st.version++;
      rms.changed();
      return id;
    },
    'javax/microedition/rms/RecordStore.delete1(Ljava/lang/String;I)Z': (t, name, id) => {
      const st = rms.get(name);
      if (!st.records.delete(id)) return false;
      st.version++;
      rms.changed();
      return true;
    },
    'javax/microedition/rms/RecordStore.get0(Ljava/lang/String;I)[B': (t, name, id) => {
      const r = rms.get(name).records.get(id);
      if (!r) return null;
      return vm.wrapArray('B', new Int8Array(r.slice().buffer));
    },
    'javax/microedition/rms/RecordStore.set0(Ljava/lang/String;I[BII)Z': (t, name, id, d, off, len) => {
      const st = rms.get(name);
      if (!st.records.has(id)) return false;
      st.records.set(id, d === null ? new Uint8Array(0) : bytesOf(d, off, len));
      st.version++;
      rms.changed();
      return true;
    },
    'javax/microedition/rms/RecordStore.ids0(Ljava/lang/String;)[I': (t, name) => {
      const ids = [...rms.get(name).records.keys()].sort((a, b) => a - b);
      return vm.wrapArray('I', Int32Array.from(ids));
    },

    // ---------------------------------------------------- media
    // Music files on the memory card do not exist here: such a player is silent instead of stopping the game.
    'javax/microedition/media/Manager.createPlayer(Ljava/lang/String;)Ljavax/microedition/media/Player;': (t, locator) => {
      if (locator === null || !/^(file|https?|rtsp):/i.test(locator)) return new CallJava(vm.loadClass('javax/microedition/media/Manager').methods.get('createPlayer(Ljava/lang/String;)Ljavax/microedition/media/Player;'), [locator]);
      const c = vm.loadClass('javax/microedition/media/PlayerImpl'), o = new JObject(c);
      return new CallJava(c.methods.get('<init>([BLjava/lang/String;)V'), [o, null, 'audio/midi'], () => o, c);
    },
    'javax/microedition/media/Manager.playTone(III)V': (t, note, dur, vol) => host.audio.playTone(note, dur, vol),
    'javax/microedition/media/PlayerImpl.create0([BLjava/lang/String;)I': (t, data, type) => {
      const bytes = data === null ? null : new Uint8Array(data.buffer, data.byteOffset, data.length).slice();
      return host.audio.create(bytes, type);
    },
    'javax/microedition/media/PlayerImpl.start0(II)V': (t, self, h, loops) => {
      players.set(h, self);
      host.audio.start(h, loops, () => postEvent(EV.PLAYER, 1, 0, self));
    },
    'javax/microedition/media/PlayerImpl.stop0(I)V': (t, self, h) => host.audio.stop(h),
    'javax/microedition/media/PlayerImpl.close0(I)V': (t, self, h) => { players.delete(h); host.audio.close(h); },
    'javax/microedition/media/PlayerImpl.volume0(II)V': (t, self, h, v) => host.audio.volume(h, v),
    'javax/microedition/media/PlayerImpl.time0(I)J': (t, self, h) => BigInt(Math.round(host.audio.time(h) * 1e6)),
    'javax/microedition/media/PlayerImpl.duration0(I)J': (t, self, h) => { const d = host.audio.duration(h); return d < 0 ? -1n : BigInt(Math.round(d * 1e6)); },
    'javax/microedition/media/PlayerImpl.seq0(I[B)V': (t, self, h, seq) => host.audio.setToneSequence(h, new Uint8Array(seq.buffer, seq.byteOffset, seq.length).slice()),
  };

  const api = {
    postEvent,
    requestRepaint,
    keyPressed: (code) => postEvent(EV.KEY_PRESSED, code, 0),
    keyReleased: (code) => postEvent(EV.KEY_RELEASED, code, 0),
    keyRepeated: (code) => postEvent(EV.KEY_REPEATED, code, 0),
    pointer: (type, x, y) => postEvent(type, x, y),
    command: (cmd) => postEvent(EV.COMMAND, 0, 0, cmd),
    listSelect: (i) => postEvent(EV.LIST_SELECT, i, 0),
    itemState: (item, a, b) => postEvent(EV.ITEM_STATE, a, b, item),
    pause: () => postEvent(EV.PAUSE, 0, 0),
    resume: () => postEvent(EV.RESUME, 0, 0),
    field: (obj, cls, name) => obj.f[F(cls, name)],
    makeFont,
    pixelsOf,
  };
  return { natives: n, api };
}
