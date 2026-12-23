// JSR-184 (Mobile 3D Graphics, M3G 1.1) written in JavaScript: scene graph, .m3g loader, animation, picking.
// Drawing is done by m3g-gl.js with WebGL. The Java side has no .class files: vm.defineClasses() creates them.
import { JObject, Async } from './jvm.js';
import { javaHash } from './natives-lang.js';
import { Renderer } from './m3g-gl.js';

const P = 'javax/microedition/m3g/';
const RAD = Math.PI / 180;

// ------------------------------------------------------------------- math (4x4 matrices, row-major)
export const ident = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function mul(a, b) {
  const r = new Float32Array(16);
  for (let i = 0; i < 16; i += 4) {
    const x = a[i], y = a[i + 1], z = a[i + 2], w = a[i + 3];
    r[i] = x * b[0] + y * b[4] + z * b[8] + w * b[12];
    r[i + 1] = x * b[1] + y * b[5] + z * b[9] + w * b[13];
    r[i + 2] = x * b[2] + y * b[6] + z * b[10] + w * b[14];
    r[i + 3] = x * b[3] + y * b[7] + z * b[11] + w * b[15];
  }
  return r;
}
export function invert(m) {
  const a = Float64Array.from(m), r = Float64Array.from(ident());
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let i = c + 1; i < 4; i++) if (Math.abs(a[i * 4 + c]) > Math.abs(a[p * 4 + c])) p = i;
    if (Math.abs(a[p * 4 + c]) < 1e-30) return null;
    if (p !== c) for (let j = 0; j < 4; j++) {
      let t = a[c * 4 + j]; a[c * 4 + j] = a[p * 4 + j]; a[p * 4 + j] = t;
      t = r[c * 4 + j]; r[c * 4 + j] = r[p * 4 + j]; r[p * 4 + j] = t;
    }
    const d = 1 / a[c * 4 + c];
    for (let j = 0; j < 4; j++) { a[c * 4 + j] *= d; r[c * 4 + j] *= d; }
    for (let i = 0; i < 4; i++) {
      if (i === c) continue;
      const f = a[i * 4 + c];
      if (f !== 0) for (let j = 0; j < 4; j++) { a[i * 4 + j] -= f * a[c * 4 + j]; r[i * 4 + j] -= f * r[c * 4 + j]; }
    }
  }
  return Float32Array.from(r);
}
export function xform(m, x, y, z, w) {
  return [m[0] * x + m[1] * y + m[2] * z + m[3] * w, m[4] * x + m[5] * y + m[6] * z + m[7] * w,
    m[8] * x + m[9] * y + m[10] * z + m[11] * w, m[12] * x + m[13] * y + m[14] * z + m[15] * w];
}
const matT = (x, y, z) => new Float32Array([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1]);
const matS = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
function matQ(q) {
  const [x, y, z, w] = q;
  return new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]);
}
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]); return l > 1e-12 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1]; }
function qaxis(deg, x, y, z) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-20 || deg === 0) return [0, 0, 0, 1];
  const a = deg * RAD / 2, s = Math.sin(a) / l;
  return [x * s, y * s, z * s, Math.cos(a)];
}
function qrot(q, v) { const r = xform(matQ(q), v[0], v[1], v[2], 0); return [r[0], r[1], r[2]]; }
// shortest rotation that takes direction a to direction b
function qbetween(a, b) {
  const la = Math.hypot(...a), lb = Math.hypot(...b);
  if (la < 1e-12 || lb < 1e-12) return [0, 0, 0, 1];
  const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  if (d < -0.99999) return Math.abs(a[0]) < 0.9 * la ? qaxis(180, 0, a[2], -a[1]) : qaxis(180, -a[2], 0, a[0]);
  const s = 1 / (la * lb);
  return qnorm([(a[1] * b[2] - a[2] * b[1]) * s, (a[2] * b[0] - a[0] * b[2]) * s, (a[0] * b[1] - a[1] * b[0]) * s, 1 + d]);
}
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  let k0 = 1 - t, k1 = t;
  if (d < 0.9999) { const o = Math.acos(d), n = Math.sin(o); k0 = Math.sin((1 - t) * o) / n; k1 = Math.sin(t * o) / n; }
  k1 *= s;
  return [a[0] * k0 + b[0] * k1, a[1] * k0 + b[1] * k1, a[2] * k0 + b[2] * k1, a[3] * k0 + b[3] * k1];
}
const rgbOf = (v) => (Math.max(0, Math.min(255, Math.round(v[0] * 255))) << 16) | (Math.max(0, Math.min(255, Math.round(v[1] * 255))) << 8) | Math.max(0, Math.min(255, Math.round(v[2] * 255)));
const byteOf = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

// ------------------------------------------------------------------- scene objects
class Object3D {
  constructor() { this.j = null; this.uid = 0; this.uobj = null; this.tracks = []; }
  refs() { return this.tracks.slice(); }
  duplicate() {
    const o = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    o.j = null; o.src = this; o.tracks = this.tracks.slice();
    o.detach();
    return o;
  }
  detach() { }
  setProp() { }
  animateSelf(time) {
    if (!this.tracks.length) return;
    const acc = new Map();
    for (const tr of this.tracks) {
      const c = tr.controller;
      if (!c || !c.activeAt(time) || c.weight <= 0) continue;
      const v = tr.seq.sample(c.position(time));
      let a = acc.get(tr.prop);
      if (!a) acc.set(tr.prop, a = { v: new Array(v.length).fill(0), w: 0 });
      for (let i = 0; i < v.length; i++) a.v[i] += v[i] * c.weight;
      a.w += c.weight;
    }
    for (const [p, a] of acc) this.setProp(p, a.v, a.w);
  }
}
export class Transform { constructor(m) { this.m = m || ident(); this.j = null; } }

class Transformable extends Object3D {
  constructor() { super(); this.t = [0, 0, 0]; this.s = [1, 1, 1]; this.q = [0, 0, 0, 1]; this.g = null; this.cm = null; }
  detach() { super.detach(); this.t = this.t.slice(); this.s = this.s.slice(); this.q = this.q.slice(); }
  composite() {
    if (!this.cm) {
      const r = matQ(this.q), s = this.s;
      for (let i = 0; i < 12; i += 4) { r[i] *= s[0]; r[i + 1] *= s[1]; r[i + 2] *= s[2]; }
      r[3] = this.t[0]; r[7] = this.t[1]; r[11] = this.t[2];
      this.cm = this.g ? mul(r, this.g) : r;
    }
    return this.cm;
  }
  setProp(p, v, w) {
    this.cm = null;
    if (p === 268) this.q = qnorm(v);
    else if (p === 270) this.s = v.length === 1 ? [v[0], v[0], v[0]] : v;
    else if (p === 275) this.t = v;
    else { this.cm = null; super.setProp(p, v, w); }
  }
}

export class Node extends Transformable {
  constructor() { super(); this.parent = null; this.visible = true; this.pickable = true; this.scope = -1; this.alpha = 1; this.zRef = null; this.yRef = null; this.zT = 144; this.yT = 144; }
  detach() { super.detach(); this.parent = null; }
  kids() { return []; }
  root() { let n = this; while (n.parent) n = n.parent; return n; }
  // matrix from this node to the coordinates of ancestor `top` (its own transform not included), or of the root's parent
  toTop(top) { let m = null; for (let n = this; n && n !== top; n = n.parent) m = m ? mul(n.composite(), m) : n.composite(); return m || ident(); }
  transformTo(target) {
    if (this.root() !== target.root()) return null;
    const i = invert(target.toTop(null));
    return i && mul(i, this.toTop(null));
  }
  align(ref) {
    if ((this.zT !== 144 || this.yT !== 144) && this.parent) {
      const vec = (kind, node) => {
        node = node || ref;
        if (!node || node === this) return null;
        const m = node.transformTo(this.parent);
        if (!m) return null;
        if (kind === 145) return [m[3] - this.t[0], m[7] - this.t[1], m[11] - this.t[2]];
        const c = kind - 146;
        return [m[c], m[4 + c], m[8 + c]];
      };
      let q = [0, 0, 0, 1];
      const z = this.zT !== 144 ? vec(this.zT, this.zRef) : null, y = this.yT !== 144 ? vec(this.yT, this.yRef) : null;
      if (z) q = qbetween([0, 0, 1], z);
      if (y) {
        if (z) { const l = qrot([-q[0], -q[1], -q[2], q[3]], y); q = qmul(q, qaxis(Math.atan2(-l[0], l[1]) / RAD, 0, 0, 1)); } else q = qbetween([0, 1, 0], y);
      }
      if (z || y) { this.q = qnorm(q); this.cm = null; }
    }
    for (const k of this.kids()) k.align(ref);
  }
  setProp(p, v, w) {
    if (p === 256) this.alpha = Math.max(0, Math.min(1, v[0]));
    else if (p === 269) this.pickable = v[0] >= 0.5;
    else if (p === 276) this.visible = v[0] >= 0.5;
    else super.setProp(p, v, w);
  }
}
class Group extends Node {
  constructor() { super(); this.children = []; }
  kids() { return this.children; }
  refs() { return [...super.refs(), ...this.children]; }
  detach() { super.detach(); this.children = this.children.map(c => { const d = c.duplicate(); d.parent = this; return d; }); }
  add(c) { if (c.parent && c.parent.children) c.parent.remove(c); c.parent = this; this.children.push(c); }
  remove(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parent = null; } }
}
class World extends Group {
  constructor() { super(); this.camera = null; this.background = null; }
  refs() { const r = super.refs(); if (this.camera) r.push(this.camera); if (this.background) r.push(this.background); return r; }
  detach() {
    const old = this.children; super.detach();
    if (this.camera) this.camera = findCopy(old, this.children, this.camera) || this.camera;
  }
}
function findCopy(a, b, node) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] === node) return b[i];
    const r = findCopy(a[i].kids(), b[i].kids(), node);
    if (r) return r;
  }
  return null;
}
class Camera extends Node {
  constructor() { super(); this.mode = 48; this.p = [0, 0, 0, 0]; this.gm = ident(); }
  detach() { super.detach(); this.p = this.p.slice(); }
  proj() {
    if (this.mode === 48) return this.gm;
    const [f, a, n, r] = this.p;
    if (this.mode === 49) { const h = f, w = a * h; return new Float32Array([2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, -2 / (r - n), -(n + r) / (r - n), 0, 0, 0, 1]); }
    const h = Math.tan(f * RAD / 2), w = a * h;
    return new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -(n + r) / (r - n), -2 * n * r / (r - n), 0, 0, -1, 0]);
  }
  setProp(p, v, w) { if (p === 263) this.p[3] = v[0]; else if (p === 264) this.p[0] = v[0]; else if (p === 267) this.p[2] = v[0]; else super.setProp(p, v, w); }
}
class Light extends Node {
  constructor() { super(); this.mode = 129; this.color = 0xffffff; this.intensity = 1; this.angle = 45; this.exp = 0; this.att = [1, 0, 0]; }
  setProp(p, v, w) { if (p === 258) this.color = rgbOf(v); else if (p === 265) this.intensity = v[0]; else if (p === 273) this.angle = v[0]; else if (p === 274) this.exp = v[0]; else super.setProp(p, v, w); }
}
export class Mesh extends Node {
  constructor(vb, ibs, apps) { super(); this.vb = vb; this.ibs = ibs; this.apps = apps; }
  refs() { return [...super.refs(), this.vb, ...this.ibs, ...this.apps].filter(Boolean); }
  detach() { super.detach(); this.apps = this.apps.slice(); this.gpu = null; }
  geometry() { return null; } // deformed arrays, for skinned and morphing meshes
}
class SkinnedMesh extends Mesh {
  constructor(vb, ibs, apps, skel) { super(vb, ibs, apps); this.skel = skel; this.bones = []; if (skel) skel.parent = this; }
  kids() { return this.skel ? [this.skel] : []; }
  refs() { const r = super.refs(); if (this.skel) r.push(this.skel); return r; }
  detach() {
    super.detach();
    if (!this.skel) return;
    const old = this.skel; this.skel = old.duplicate(); this.skel.parent = this;
    this.bones = this.bones.map(b => ({ ...b, node: findCopy([old], [this.skel], b.node) || b.node }));
  }
  addBone(node, weight, first, count) {
    const rest = this.transformTo(node);
    if (rest && weight > 0 && count > 0) this.bones.push({ node, weight, first, count, rest });
  }
  geometry() {
    const pa = this.vb.pos;
    if (!pa || !this.bones.length) return null;
    const n = pa.n, sc = this.vb.posScale, bi = this.vb.posBias, src = pa.data, nc = pa.c;
    const na = this.vb.nrm;
    const out = new Float32Array(n * 3), wsum = new Float32Array(n), no = na ? new Float32Array(n * 3) : null;
    for (const b of this.bones) {
      const to = b.node.transformTo(this);
      if (!to) continue;
      const m = mul(to, b.rest), w = b.weight, end = Math.min(n, b.first + b.count);
      for (let v = b.first; v < end; v++) {
        const x = src[v * nc] * sc + bi[0], y = src[v * nc + 1] * sc + bi[1], z = src[v * nc + 2] * sc + bi[2], o = v * 3;
        out[o] += w * (m[0] * x + m[1] * y + m[2] * z + m[3]); out[o + 1] += w * (m[4] * x + m[5] * y + m[6] * z + m[7]); out[o + 2] += w * (m[8] * x + m[9] * y + m[10] * z + m[11]);
        if (no) {
          const a = na.data[o], c = na.data[o + 1], d = na.data[o + 2];
          no[o] += w * (m[0] * a + m[1] * c + m[2] * d); no[o + 1] += w * (m[4] * a + m[5] * c + m[6] * d); no[o + 2] += w * (m[8] * a + m[9] * c + m[10] * d);
        }
        wsum[v] += w;
      }
    }
    for (let v = 0; v < n; v++) {
      const o = v * 3, w = wsum[v];
      if (w > 0) { out[o] /= w; out[o + 1] /= w; out[o + 2] /= w; } else {
        for (let k = 0; k < 3; k++) { out[o + k] = src[o + k] * sc + bi[k]; if (no) no[o + k] = na.data[o + k]; }
      }
    }
    return { pos: out, nrm: no };
  }
}
class MorphingMesh extends Mesh {
  constructor(vb, targets, ibs, apps) { super(vb, ibs, apps); this.targets = targets; this.weights = new Array(targets.length).fill(0); }
  refs() { return [...super.refs(), ...this.targets]; }
  detach() { super.detach(); this.weights = this.weights.slice(); }
  setProp(p, v, w) { if (p === 266) for (let i = 0; i < this.weights.length; i++) this.weights[i] = i < v.length ? v[i] : 0; else super.setProp(p, v, w); }
  geometry() {
    const morph = (get, scale, bias) => {
      const base = get(this.vb);
      if (!base) return null;
      const out = Float32Array.from(base.data);
      this.targets.forEach((t, i) => {
        const w = this.weights[i], a = get(t);
        if (!w || !a) return;
        for (let k = 0; k < out.length; k++) out[k] += w * (a.data[k] - base.data[k]);
      });
      if (scale !== undefined) for (let k = 0; k < out.length; k++) out[k] = out[k] * scale + bias[k % 3];
      return out;
    };
    return { pos: morph(v => v.pos, this.vb.posScale, this.vb.posBias), nrm: morph(v => v.nrm) };
  }
}
export class Sprite3D extends Node {
  constructor(scaled, image, app) { super(); this.scaled = scaled; this.app = app; this.setImage(image); }
  setImage(i) { this.image = i; this.crop = i ? [0, 0, i.w, i.h] : [0, 0, 0, 0]; }
  refs() { return [...super.refs(), this.image, this.app].filter(Boolean); }
  detach() { super.detach(); this.crop = this.crop.slice(); }
  setProp(p, v, w) { if (p === 259) for (let i = 0; i < v.length && i < 4; i++) this.crop[i] = Math.round(v[i]); else super.setProp(p, v, w); }
}
class Appearance extends Object3D {
  constructor() { super(); this.layer = 0; this.comp = null; this.fog = null; this.poly = null; this.mat = null; this.tex = [null, null]; }
  refs() { return [...super.refs(), this.comp, this.fog, this.poly, this.mat, ...this.tex].filter(Boolean); }
  detach() { super.detach(); this.tex = this.tex.slice(); }
}
class Material extends Object3D {
  constructor() { super(); this.ambient = 0x333333; this.diffuse = 0xffcccccc | 0; this.emissive = 0; this.specular = 0; this.shin = 0; this.track = false; }
  setProp(p, v) {
    if (p === 256) this.diffuse = (byteOf(v[0]) << 24) | (this.diffuse & 0xffffff);
    else if (p === 257) this.ambient = rgbOf(v);
    else if (p === 261) this.diffuse = (this.diffuse & 0xff000000) | rgbOf(v);
    else if (p === 262) this.emissive = rgbOf(v);
    else if (p === 272) this.specular = rgbOf(v);
    else if (p === 271) this.shin = v[0];
  }
}
class CompositingMode extends Object3D { constructor() { super(); this.blend = 68; this.thr = 0; this.aw = true; this.cw = true; this.dw = true; this.dt = true; this.df = 0; this.du = 0; } }
class PolygonMode extends Object3D { constructor() { super(); this.cull = 160; this.wind = 168; this.shade = 165; this.two = false; this.local = false; this.persp = false; } }
class Fog extends Object3D {
  constructor() { super(); this.mode = 81; this.density = 1; this.near = 0; this.far = 1; this.color = 0; }
  setProp(p, v) { if (p === 258) this.color = rgbOf(v); else if (p === 260) this.density = Math.max(0, v[0]); else if (p === 263) this.far = v[0]; else if (p === 267) this.near = v[0]; }
}
const BPP = { 96: 1, 97: 1, 98: 2, 99: 3, 100: 4 };
export class Image2D extends Object3D {
  constructor(fmt, w, h, mutable) { super(); this.fmt = fmt; this.w = w; this.h = h; this.mutable = mutable; this.data = new Uint8Array(w * h * 4); this.ver = 0; }
  detach() { super.detach(); this.data = this.data.slice(); this.gpu = null; }
  get hasColor() { return this.fmt !== 96; }
  get hasAlpha() { return this.fmt === 96 || this.fmt === 98 || this.fmt === 100; }
  put(x, y, w, h, src, pal) {
    const f = this.fmt, b = BPP[f], d = this.data;
    let s = 0;
    for (let j = 0; j < h; j++) {
      let o = ((y + j) * this.w + x) * 4;
      for (let i = 0; i < w; i++, o += 4) {
        let a = src, k = s;
        if (pal) { a = pal; k = src[s++] * b; } else s += b;
        if (f === 99 || f === 100) { d[o] = a[k]; d[o + 1] = a[k + 1]; d[o + 2] = a[k + 2]; d[o + 3] = f === 100 ? a[k + 3] : 255; } else if (f === 96) { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = a[k]; } else { d[o] = d[o + 1] = d[o + 2] = a[k]; d[o + 3] = f === 98 ? a[k + 1] : 255; }
      }
    }
    this.ver++;
  }
  putArgb(px) {
    const f = this.fmt, d = this.data;
    for (let i = 0, o = 0; i < px.length; i++, o += 4) {
      const p = px[i], a = p >>> 24, r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
      if (f === 99 || f === 100) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = f === 100 ? a : 255; } else {
        const l = (r * 77 + g * 150 + b * 29) >> 8;
        if (f === 96) { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = a < 255 ? a : l; } else { d[o] = d[o + 1] = d[o + 2] = l; d[o + 3] = f === 98 ? a : 255; }
      }
    }
    this.ver++;
  }
}
class Texture2D extends Transformable {
  constructor(img) { super(); this.image = img; this.blendColor = 0; this.func = 227; this.ws = 241; this.wt = 241; this.lf = 208; this.imf = 210; }
  refs() { return [...super.refs(), this.image].filter(Boolean); }
  setProp(p, v, w) { if (p === 258) this.blendColor = rgbOf(v); else super.setProp(p, v, w); }
}
class Background extends Object3D {
  constructor() { super(); this.color = 0; this.image = null; this.mx = 32; this.my = 32; this.crop = [0, 0, 0, 0]; this.cc = true; this.dc = true; }
  setImage(i) { this.image = i; if (i) this.crop = [0, 0, i.w, i.h]; }
  refs() { return this.image ? [...super.refs(), this.image] : super.refs(); }
  detach() { super.detach(); this.crop = this.crop.slice(); }
  setProp(p, v) { if (p === 256) this.color = (byteOf(v[0]) << 24) | (this.color & 0xffffff); else if (p === 258) this.color = (this.color & 0xff000000) | rgbOf(v); else if (p === 259) for (let i = 0; i < v.length && i < 4; i++) this.crop[i] = Math.round(v[i]); }
}
class VertexArray extends Object3D {
  constructor(n, c, size) { super(); this.n = n; this.c = c; this.size = size; this.data = size === 1 ? new Int8Array(n * c) : new Int16Array(n * c); this.ver = 0; }
  detach() { super.detach(); this.data = this.data.slice(); this.gpu = null; }
}
export class VertexBuffer extends Object3D {
  constructor() { super(); this.pos = null; this.posScale = 1; this.posBias = [0, 0, 0]; this.nrm = null; this.col = null; this.tc = [null, null]; this.color = -1; }
  refs() { return [...super.refs(), this.pos, this.nrm, this.col, ...this.tc.map(t => t && t.a)].filter(Boolean); }
  detach() { super.detach(); this.tc = this.tc.slice(); }
  setProp(p, v) { if (p === 256) this.color = (byteOf(v[0]) << 24) | (this.color & 0xffffff); else if (p === 258) this.color = (this.color & 0xff000000) | rgbOf(v); }
}
class TriangleStripArray extends Object3D {
  constructor(indices, strips) {
    super();
    const out = [];
    let p = 0;
    for (const len of strips) {
      for (let i = 2; i < len; i++) {
        const a = indices(p + i - 2), b = indices(p + i - 1), c = indices(p + i);
        if (a === b || b === c || a === c) continue;
        if (i & 1) out.push(b, a, c); else out.push(a, b, c);
      }
      p += len;
    }
    this.tris = Uint16Array.from(out);
  }
}
class AnimationController extends Object3D {
  constructor() { super(); this.start = 0; this.end = 0; this.speed = 1; this.weight = 1; this.refSeq = 0; this.refWorld = 0; }
  activeAt(t) { return this.start === this.end || (t >= this.start && t < this.end); }
  position(t) { return this.refSeq + this.speed * (t - this.refWorld); }
}
class AnimationTrack extends Object3D {
  constructor(seq, prop) { super(); this.seq = seq; this.prop = prop; this.controller = null; }
  refs() { return [...super.refs(), this.seq, this.controller].filter(Boolean); }
}
class KeyframeSequence extends Object3D {
  constructor(n, c, type) { super(); this.n = n; this.c = c; this.type = type; this.times = new Int32Array(n); this.vals = Array.from({ length: n }, () => new Float32Array(c)); this.dur = 0; this.repeat = 192; this.first = 0; this.last = n - 1; }
  detach() { super.detach(); this.times = this.times.slice(); this.vals = this.vals.map(v => v.slice()); }
  sample(t) {
    const cnt = this.last >= this.first ? this.last - this.first + 1 : this.n - this.first + this.last + 1;
    const at = i => (this.first + i) % this.n;
    const loop = this.repeat === 193 && this.dur > 0;
    if (loop) { t %= this.dur; if (t < 0) t += this.dur; }
    const T = i => this.times[at(i)];
    if (cnt < 2) return Array.from(this.vals[at(0)]);
    let i = -1;
    if (t >= T(cnt - 1)) i = cnt - 1; else if (t >= T(0)) { let lo = 0, hi = cnt - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T(m) <= t) lo = m; else hi = m; } i = lo; }
    if (!loop) { if (i < 0) return Array.from(this.vals[at(0)]); if (i === cnt - 1) return Array.from(this.vals[at(i)]); }
    let j, t0, t1;
    if (i < 0) { i = cnt - 1; j = 0; t0 = T(i) - this.dur; t1 = T(0); } else if (i === cnt - 1) { j = 0; t0 = T(i); t1 = T(0) + this.dur; } else { j = i + 1; t0 = T(i); t1 = T(j); }
    const a = this.vals[at(i)], b = this.vals[at(j)], s = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    if (this.type === 180) return Array.from(a);
    if ((this.type === 177 || this.type === 179) && this.c === 4) return slerp(a, b, s);
    if (this.type === 178) {
      const wrap = k => loop ? (k + cnt) % cnt : Math.max(0, Math.min(cnt - 1, k));
      const p = this.vals[at(wrap(i - 1))], n = this.vals[at(wrap(j + 1))];
      const s2 = s * s, s3 = s2 * s, out = [];
      for (let k = 0; k < this.c; k++) {
        const m0 = !loop && i === 0 ? 0 : (b[k] - p[k]) / 2, m1 = !loop && j === cnt - 1 ? 0 : (n[k] - a[k]) / 2;
        out.push((2 * s3 - 3 * s2 + 1) * a[k] + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * b[k] + (s3 - s2) * m1);
      }
      return out;
    }
    return Array.from(a, (v, k) => v + (b[k] - v) * s);
  }
}

// ------------------------------------------------------------------- .m3g files
async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
const M3G_ID = [0xab, 0x4a, 0x53, 0x52, 0x31, 0x38, 0x34, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
export const isM3G = b => b.length > 12 && M3G_ID.every((v, i) => b[i] === v);

class Reader {
  constructor(b, objs) { this.b = b; this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); this.p = 0; this.objs = objs; this.used = null; }
  u8() { return this.b[this.p++]; }
  bool() { return this.b[this.p++] !== 0; }
  u16() { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  vec(n) { const a = []; for (let i = 0; i < n; i++) a.push(this.f32()); return a; }
  rgb() { return (this.u8() << 16) | (this.u8() << 8) | this.u8(); }
  rgba() { const c = this.rgb(); return (this.u8() << 24) | c; }
  bytes() { const n = this.i32(); const r = this.b.subarray(this.p, this.p + n); this.p += n; return r; }
  ref() { const i = this.i32(); if (i === 0) return null; const o = this.objs[i] || null; if (o) this.used.add(o); return o; }
  list(f) { const n = this.i32(), a = []; for (let i = 0; i < n; i++) a.push(f()); return a; }
  object3d(o) {
    o.uid = this.i32();
    o.tracks = this.list(() => this.ref()).filter(Boolean);
    const params = this.list(() => [this.i32(), this.bytes().slice()]);
    if (params.length) o.params = params;
    return o;
  }
  transformable(o) {
    this.object3d(o);
    if (this.bool()) { o.t = this.vec(3); o.s = this.vec(3); const a = this.f32(), v = this.vec(3); o.q = qaxis(a, ...v); }
    if (this.bool()) o.g = Float32Array.from(this.vec(16));
    return o;
  }
  node(o) {
    this.transformable(o);
    o.visible = this.bool(); o.pickable = this.bool(); o.alpha = this.u8() / 255; o.scope = this.i32();
    if (this.bool()) { o.zT = this.u8(); o.yT = this.u8(); o.zRef = this.ref(); o.yRef = this.ref(); }
    return o;
  }
  group(o) { this.node(o); for (const c of this.list(() => this.ref())) if (c) o.add(c); return o; }
  mesh(o) {
    this.node(o);
    o.vb = this.ref(); o.ibs = []; o.apps = [];
    for (let n = this.i32(); n > 0; n--) { o.ibs.push(this.ref()); o.apps.push(this.ref()); }
    return o;
  }
  read(type) {
    switch (type) {
      case 1: { const o = this.object3d(new AnimationController()); o.speed = this.f32(); o.weight = this.f32(); o.start = this.i32(); o.end = this.i32(); o.refSeq = this.f32(); o.refWorld = this.i32(); return o; }
      case 2: { const o = this.object3d(new AnimationTrack(null, 0)); o.seq = this.ref(); o.controller = this.ref(); o.prop = this.i32(); return o; }
      case 3: { const o = this.object3d(new Appearance()); o.layer = (this.u8() << 24) >> 24; o.comp = this.ref(); o.fog = this.ref(); o.poly = this.ref(); o.mat = this.ref(); o.tex = this.list(() => this.ref()); while (o.tex.length < 2) o.tex.push(null); return o; }
      case 4: { const o = this.object3d(new Background()); o.color = this.rgba(); o.image = this.ref(); o.mx = this.u8(); o.my = this.u8(); o.crop = [this.i32(), this.i32(), this.i32(), this.i32()]; o.dc = this.bool(); o.cc = this.bool(); return o; }
      case 5: { const o = this.node(new Camera()); o.mode = this.u8(); if (o.mode === 48) o.gm = Float32Array.from(this.vec(16)); else o.p = this.vec(4); return o; }
      case 6: { const o = this.object3d(new CompositingMode()); o.dt = this.bool(); o.dw = this.bool(); o.cw = this.bool(); o.aw = this.bool(); o.blend = this.u8(); o.thr = this.u8() / 255; o.df = this.f32(); o.du = this.f32(); return o; }
      case 7: { const o = this.object3d(new Fog()); o.color = this.rgb(); o.mode = this.u8(); if (o.mode === 80) o.density = this.f32(); else { o.near = this.f32(); o.far = this.f32(); } return o; }
      case 8: { const o = this.object3d(new PolygonMode()); o.cull = this.u8(); o.shade = this.u8(); o.wind = this.u8(); o.two = this.bool(); o.local = this.bool(); o.persp = this.bool(); return o; }
      case 9: return this.group(new Group());
      case 10: {
        const h = this.object3d(new Object3D()); const fmt = this.u8(), mut = this.bool(), w = this.i32(), ht = this.i32();
        const o = new Image2D(fmt, w, ht, mut); o.uid = h.uid; o.tracks = h.tracks; o.params = h.params;
        if (!mut) { const pal = this.bytes(), px = this.bytes(); o.put(0, 0, w, ht, px, pal.length ? pal : null); }
        return o;
      }
      case 11: {
        const h = this.object3d(new Object3D()); const e = this.u8(); let get;
        if (e < 128) { const s = e === 0 ? this.i32() : e === 1 ? this.u8() : this.u16(); get = i => s + i; } else { const a = this.list(e === 128 ? () => this.i32() : e === 129 ? () => this.u8() : () => this.u16()); get = i => a[i]; }
        const o = new TriangleStripArray(get, this.list(() => this.i32())); o.uid = h.uid; o.tracks = h.tracks; o.params = h.params; return o;
      }
      case 12: { const o = this.node(new Light()); o.att = this.vec(3); o.color = this.rgb(); o.mode = this.u8(); o.intensity = this.f32(); o.angle = this.f32(); o.exp = this.f32(); return o; }
      case 13: { const o = this.object3d(new Material()); o.ambient = this.rgb(); o.diffuse = this.rgba(); o.emissive = this.rgb(); o.specular = this.rgb(); o.shin = this.f32(); o.track = this.bool(); return o; }
      case 14: return this.mesh(new Mesh(null, [], []));
      case 15: { const o = this.mesh(new MorphingMesh(null, [], [], [])); for (let n = this.i32(); n > 0; n--) { o.targets.push(this.ref()); o.weights.push(this.f32()); } return o; }
      case 16: {
        const o = this.mesh(new SkinnedMesh(null, [], [], null)); o.skel = this.ref(); if (o.skel) o.skel.parent = o;
        for (let n = this.i32(); n > 0; n--) { const b = this.ref(), f = this.i32(), c = this.i32(), w = this.i32(); if (b) o.addBone(b, w, f, c); }
        return o;
      }
      case 17: { const o = this.transformable(new Texture2D(null)); o.image = this.ref(); o.blendColor = this.rgb(); o.func = this.u8(); o.ws = this.u8(); o.wt = this.u8(); o.lf = this.u8(); o.imf = this.u8(); return o; }
      case 18: { const o = this.node(new Sprite3D(false, null, null)); o.image = this.ref(); o.app = this.ref(); o.scaled = this.bool(); o.crop = [this.i32(), this.i32(), this.i32(), this.i32()]; return o; }
      case 19: {
        const h = this.object3d(new Object3D()); const type2 = this.u8(), rep = this.u8(), enc = this.u8(), dur = this.i32(), f = this.i32(), l = this.i32(), c = this.i32(), n = this.i32();
        const o = new KeyframeSequence(n, c, type2); o.uid = h.uid; o.tracks = h.tracks; o.params = h.params; o.repeat = rep; o.dur = dur; o.first = f; o.last = l;
        const bias = enc ? this.vec(c) : null, sc = enc ? this.vec(c) : null;
        for (let i = 0; i < n; i++) { o.times[i] = this.i32(); for (let k = 0; k < c; k++) o.vals[i][k] = enc === 0 ? this.f32() : enc === 1 ? bias[k] + sc[k] * this.u8() / 255 : bias[k] + sc[k] * this.u16() / 65535; }
        return o;
      }
      case 20: {
        const h = this.object3d(new Object3D()); const size = this.u8(), c = this.u8(), enc = this.u8(), n = this.u16();
        const o = new VertexArray(n, c, size); o.uid = h.uid; o.tracks = h.tracks; o.params = h.params;
        const d = o.data;
        for (let i = 0; i < n * c; i++) { const v = size === 1 ? this.u8() : this.u16(); d[i] = enc === 1 && i >= c ? d[i - c] + v : v; }
        return o;
      }
      case 21: {
        const o = this.object3d(new VertexBuffer()); o.color = this.rgba(); o.pos = this.ref(); o.posBias = this.vec(3); o.posScale = this.f32(); o.nrm = this.ref(); o.col = this.ref();
        this.list(() => ({ a: this.ref(), bias: this.vec(3), scale: this.f32() })).forEach((t, i) => { if (i < 2 && t.a) o.tc[i] = t; });
        return o;
      }
      case 22: { const o = this.group(new World()); o.camera = this.ref(); o.background = this.ref(); return o; }
      default: return null;
    }
  }
}

async function parseM3G(bytes, loadExternal) {
  const objs = [null], used = new Set();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12;
  while (p + 13 <= bytes.length) {
    const scheme = bytes[p], total = dv.getUint32(p + 1, true), ulen = dv.getUint32(p + 5, true);
    if (total < 13) break;
    let data = bytes.subarray(p + 9, Math.min(bytes.length, p + total - 4));
    if (scheme === 1) data = await inflate(data);
    else data = data.subarray(0, ulen);
    p += total;
    const r = new Reader(data, objs);
    r.used = used;
    while (r.p + 5 <= data.length) {
      const type = r.u8(), len = r.i32(), end = r.p + len;
      let o = null;
      if (type === 255) { const n = r.b.indexOf(0, r.p); const uri = new TextDecoder().decode(r.b.subarray(r.p, n < 0 ? end : n)); const x = await loadExternal(uri); o = (x && x[0]) || null; if (o) o.external = true; } else if (type !== 0) o = r.read(type);
      objs.push(o);
      r.p = end;
    }
  }
  return objs.filter(o => o && !used.has(o));
}

// ------------------------------------------------------------------- picking
function pickMesh(node, m, o, d, hit) {
  const inv = invert(m);
  if (!inv || !node.vb || !node.vb.pos) return;
  const vb = node.vb, lo = xform(inv, o[0], o[1], o[2], 1), ld = xform(inv, d[0], d[1], d[2], 0);
  const g = node.geometry(), pos = g ? g.pos : vb.pos.data, nc = g ? 3 : vb.pos.c, sc = g ? 1 : vb.posScale, b = g ? [0, 0, 0] : vb.posBias;
  node.ibs.forEach((ib, sub) => {
    const app = node.apps[sub];
    if (!app || !ib) return;
    const pm = app.poly, cull = pm ? pm.cull : 160, cw = pm && pm.wind === 169;
    const tr = ib.tris;
    for (let i = 0; i < tr.length; i += 3) {
      const ia = tr[i], i1 = tr[i + 1], i2 = tr[i + 2], a = ia * nc, e = i1 * nc, f = i2 * nc;
      const ax = pos[a] * sc + b[0], ay = pos[a + 1] * sc + b[1], az = pos[a + 2] * sc + b[2];
      const e1x = pos[e] * sc + b[0] - ax, e1y = pos[e + 1] * sc + b[1] - ay, e1z = pos[e + 2] * sc + b[2] - az;
      const e2x = pos[f] * sc + b[0] - ax, e2y = pos[f + 1] * sc + b[1] - ay, e2z = pos[f + 2] * sc + b[2] - az;
      const px = ld[1] * e2z - ld[2] * e2y, py = ld[2] * e2x - ld[0] * e2z, pz = ld[0] * e2y - ld[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det === 0) continue;
      const front = cw ? det < 0 : det > 0;
      if ((cull === 160 && !front) || (cull === 161 && front)) continue;
      const id = 1 / det, tx = lo[0] - ax, ty = lo[1] - ay, tz = lo[2] - az;
      const u = (tx * px + ty * py + tz * pz) * id;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (ld[0] * qx + ld[1] * qy + ld[2] * qz) * id;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * id;
      if (t < 0 || t >= hit.dist) continue;
      hit.dist = t; hit.node = node; hit.sub = sub;
      const w = 1 - u - v, na = vb.nrm;
      const mix = (A, k, c) => A[ia * c + k] * w + A[i1 * c + k] * u + A[i2 * c + k] * v;
      let n = na ? [mix(na.data, 0, 3), mix(na.data, 1, 3), mix(na.data, 2, 3)] : [e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x];
      const l = Math.hypot(...n) || 1;
      hit.normal = n.map(x => x / l);
      hit.st = [0, 1].map(k => {
        const tc = vb.tc[k];
        if (!tc) return [0, 0];
        const c = tc.a.c, s = [0, 1, 2].map(q => q < c ? mix(tc.a.data, q, c) * tc.scale + tc.bias[q] : 0);
        const tm = app.tex[k];
        if (!tm) return s;
        const r2 = xform(tm.composite(), s[0], s[1], s[2], 1);
        return [r2[0] / (r2[3] || 1), r2[1] / (r2[3] || 1)];
      });
    }
  });
}
function pickNode(node, m, scope, o, d, hit) {
  if (!node.pickable) return;
  if (node instanceof Mesh && (node.scope & scope)) pickMesh(node, m, o, d, hit);
  for (const k of node.kids()) pickNode(k, mul(m, k.composite()), scope, o, d, hit);
}

// ------------------------------------------------------------------- Java classes
const CTOR = { Object3D, Transformable, Node, Group, World, Camera, Light, Mesh, SkinnedMesh, MorphingMesh, Sprite3D, Appearance, Material, CompositingMode, PolygonMode,
  Fog, Image2D, Texture2D, Background, VertexArray, VertexBuffer, IndexBuffer: null, TriangleStripArray, AnimationController, AnimationTrack, KeyframeSequence };
const NAMES = new Map(Object.entries(CTOR).filter(e => e[1]).map(([k, v]) => [v, k]));

export function installM3G(vm, host, pixelsOf) {
  const NPE = () => vm.throwNew('java/lang/NullPointerException');
  const IAE = (m) => vm.throwNew('java/lang/IllegalArgumentException', m || null);
  const IOB = () => vm.throwNew('java/lang/IndexOutOfBoundsException');
  let renderer = null;
  const R = () => {
    if (!renderer) {
      try { renderer = new Renderer(host.createCanvas); } catch (e) { vm.missing.add(P + 'WebGL'); throw e; } // reported as "needs 3D"
    }
    return renderer;
  };
  const w = (o) => { // JS object -> Java object
    if (!o) return null;
    if (!o.j) { o.j = new JObject(vm.loadClass(P + (NAMES.get(o.constructor) || 'Transform'))); o.j.$m = o; }
    return o.j;
  };
  const u = (o) => o === null || o === undefined ? null : o.$m;
  const need = (o) => { if (o === null) throw NPE(); return o.$m; };
  const uArr = (a) => { if (a === null) throw NPE(); return a.map(x => u(x)); };
  const wArr = (cls, a) => { const r = vm.newArray('L' + P + cls + ';', a.length); a.forEach((o, i) => { r[i] = w(o); }); return r; };
  const box = (cls, v) => { const o = new JObject(vm.loadClass('java/lang/' + cls)); o.f[vm.fieldSlot('java/lang/' + cls, 'value')] = v; return o; };
  // builds a java.util.Hashtable without running Java code
  function hashtable(pairs) {
    const HT = 'java/util/Hashtable', EN = HT + '$Entry';
    const h = new JObject(vm.loadClass(HT)), n = Math.max(11, pairs.length * 2);
    const table = vm.newArray('L' + EN + ';', n), ec = vm.loadClass(EN);
    for (const [k, v] of pairs) {
      const hash = typeof k === 'string' ? javaHash(k) : k.f[vm.fieldSlot('java/lang/Integer', 'value')];
      const e = new JObject(ec), i = (hash & 0x7fffffff) % n;
      e.f[vm.fieldSlot(EN, 'hash')] = hash; e.f[vm.fieldSlot(EN, 'key')] = k; e.f[vm.fieldSlot(EN, 'value')] = v; e.f[vm.fieldSlot(EN, 'next')] = table[i];
      table[i] = e;
    }
    h.f[vm.fieldSlot(HT, 'table')] = table; h.f[vm.fieldSlot(HT, 'count')] = pairs.length; h.f[vm.fieldSlot(HT, 'threshold')] = (n * 3) >> 2;
    return h;
  }

  const defs = {};
  // Methods get the JS object as the first argument. Constructors (key "(...)V") return the new JS object.
  const def = (name, sup, methods, opts = {}) => {
    const m = {};
    for (const [k, fn] of Object.entries(methods)) {
      if (k[0] === '(') m['<init>' + k] = (t, self, ...a) => { const o = fn(...a); o.j = self; self.$m = o; };
      else if (k.startsWith('static ')) m[k] = (t, ...a) => fn(...a);
      else m[k] = (t, self, ...a) => fn(self.$m, ...a);
    }
    defs[P + name] = { super: sup ? P + sup : 'java/lang/Object', methods: m, abstract: !!opts.abstract };
  };
  // plain getters/setters: [Java name without get/set/is, type, JS property]
  const props = (list) => {
    const o = {};
    for (const [n, ty, k, get] of list) {
      o[`set${n}(${ty})V`] = (s, v) => { s[k] = ty === 'Z' ? !!v : v; };
      o[`${get || (ty === 'Z' ? 'is' : 'get') + n}()${ty}`] = (s) => s[k];
    }
    return o;
  };
  const refProp = (n, cls, k) => ({ [`set${n}(L${P}${cls};)V`]: (s, v) => { s[k] = u(v); }, [`get${n}()L${P}${cls};`]: (s) => w(s[k]) });
  const L = (c) => 'L' + P + c + ';';
  const T = L('Transform');

  def('Object3D', null, {
    'animate(I)I': (s, time) => {
      const seen = new Set(), stack = [s];
      while (stack.length) { const o = stack.pop(); if (seen.has(o)) continue; seen.add(o); o.animateSelf(time); if (!(o instanceof AnimationTrack)) for (const r of o.refs()) if (!(r instanceof AnimationTrack)) stack.push(r); }
      return 0;
    },
    [`addAnimationTrack(${L('AnimationTrack')})V`]: (s, t) => { s.tracks.push(need(t)); },
    [`removeAnimationTrack(${L('AnimationTrack')})V`]: (s, t) => { const i = s.tracks.indexOf(u(t)); if (i >= 0) s.tracks.splice(i, 1); },
    'getAnimationTrackCount()I': (s) => s.tracks.length,
    [`getAnimationTrack(I)${L('AnimationTrack')}`]: (s, i) => { if (i < 0 || i >= s.tracks.length) throw IOB(); return w(s.tracks[i]); },
    [`duplicate()${L('Object3D')}`]: (s) => w(s.duplicate()),
    [`find(I)${L('Object3D')}`]: (s, id) => {
      const seen = new Set(), go = (o) => { if (seen.has(o)) return null; seen.add(o); if (o.uid === id) return o; for (const r of o.refs()) { const x = go(r); if (x) return x; } return null; };
      return w(go(s));
    },
    [`getReferences([${L('Object3D')})I`]: (s, a) => { const r = s.refs(); if (a) { if (a.length < r.length) throw IAE(); r.forEach((o, i) => { a[i] = w(o); }); } return r.length; },
    ...props([['UserID', 'I', 'uid']]),
    'setUserObject(Ljava/lang/Object;)V': (s, o) => { s.uobj = o; s.params = null; },
    'getUserObject()Ljava/lang/Object;': (s) => {
      if (s.params) { s.uobj = hashtable(s.params.map(([k, b]) => [box('Integer', k), vm.wrapArray('B', new Int8Array(b.buffer, b.byteOffset, b.length))])); s.params = null; }
      return s.uobj;
    },
  }, { abstract: true });

  const touch = (fn) => (s, ...a) => { s.cm = null; fn(s, ...a); };
  const fill = (a, v) => { if (a === null) throw NPE(); if (a.length < v.length) throw IAE(); for (let i = 0; i < v.length; i++) a[i] = v[i]; };
  def('Transformable', 'Object3D', {
    'setTranslation(FFF)V': touch((s, x, y, z) => { s.t = [x, y, z]; }),
    'translate(FFF)V': touch((s, x, y, z) => { s.t = [s.t[0] + x, s.t[1] + y, s.t[2] + z]; }),
    'getTranslation([F)V': (s, a) => fill(a, s.t),
    'setScale(FFF)V': touch((s, x, y, z) => { s.s = [x, y, z]; }),
    'scale(FFF)V': touch((s, x, y, z) => { s.s = [s.s[0] * x, s.s[1] * y, s.s[2] * z]; }),
    'getScale([F)V': (s, a) => fill(a, s.s),
    'setOrientation(FFFF)V': touch((s, a, x, y, z) => { s.q = qaxis(a, x, y, z); }),
    'preRotate(FFFF)V': touch((s, a, x, y, z) => { s.q = qnorm(qmul(qaxis(a, x, y, z), s.q)); }),
    'postRotate(FFFF)V': touch((s, a, x, y, z) => { s.q = qnorm(qmul(s.q, qaxis(a, x, y, z))); }),
    'getOrientation([F)V': (s, a) => { const q = s.q, l = Math.hypot(q[0], q[1], q[2]); fill(a, l < 1e-7 ? [0, 0, 0, 1] : [2 * Math.atan2(l, q[3]) / RAD, q[0] / l, q[1] / l, q[2] / l]); },
    [`setTransform(${T})V`]: touch((s, t) => { s.g = t === null ? null : t.$m.m.slice(); }),
    [`getTransform(${T})V`]: (s, t) => { need(t).m = s.g ? s.g.slice() : ident(); },
    [`getCompositeTransform(${T})V`]: (s, t) => { need(t).m = s.composite().slice(); },
  }, { abstract: true });
  def('Node', 'Transformable', {
    ...props([['RenderingEnable', 'Z', 'visible', 'isRenderingEnabled'], ['PickingEnable', 'Z', 'pickable', 'isPickingEnabled'], ['Scope', 'I', 'scope'], ['AlphaFactor', 'F', 'alpha']]),
    [`getParent()${L('Node')}`]: (s) => w(s.parent),
    [`getTransformTo(${L('Node')}${T})Z`]: (s, n, t) => { const m = s.transformTo(need(n)); if (!m) return false; need(t).m = m; return true; },
    [`align(${L('Node')})V`]: (s, n) => s.align(n === null ? s : n.$m),
    [`setAlignment(${L('Node')}I${L('Node')}I)V`]: (s, zr, zt, yr, yt) => { s.zRef = u(zr); s.zT = zt; s.yRef = u(yr); s.yT = yt; },
    'getAlignmentTarget(I)I': (s, a) => a === 148 ? s.zT : s.yT,
    [`getAlignmentReference(I)${L('Node')}`]: (s, a) => w(a === 148 ? s.zRef : s.yRef),
  }, { abstract: true });
  const pick = (s, scope, o, d, ri) => {
    const hit = { dist: Infinity, node: null };
    pickNode(s, ident(), scope, o, d, hit);
    if (!hit.node) return false;
    if (ri !== null) Object.assign(ri, { $hit: { ...hit, ray: [...o, ...d] } });
    return true;
  };
  def('Group', 'Node', {
    '()V': () => new Group(),
    [`addChild(${L('Node')})V`]: (s, c) => { const n = need(c); if (n === s || n instanceof World) throw IAE(); s.add(n); },
    [`removeChild(${L('Node')})V`]: (s, c) => { if (c !== null) s.remove(c.$m); },
    'getChildCount()I': (s) => s.children.length,
    [`getChild(I)${L('Node')}`]: (s, i) => { if (i < 0 || i >= s.children.length) throw IOB(); return w(s.children[i]); },
    [`pick(IFFFFFF${L('RayIntersection')})Z`]: (s, scope, ox, oy, oz, dx, dy, dz, ri) => pick(s, scope, [ox, oy, oz], [dx, dy, dz], ri),
    [`pick(IFF${L('Camera')}${L('RayIntersection')})Z`]: (s, scope, x, y, cam, ri) => {
      const c = need(cam), m = c.transformTo(s), pi = invert(c.proj());
      if (!m || !pi) return false;
      const at = z => { const v = xform(mul(m, pi), x * 2 - 1, 1 - y * 2, z, 1); return v.slice(0, 3).map(k => k / v[3]); };
      const a = at(-1), b = at(1);
      return pick(s, scope, a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ri);
    },
  });
  def('World', 'Group', { '()V': () => new World(), ...refProp('ActiveCamera', 'Camera', 'camera'), ...refProp('Background', 'Background', 'background') });
  def('Camera', 'Node', {
    '()V': () => new Camera(),
    'setParallel(FFFF)V': (s, a, b, c, d) => { s.mode = 49; s.p = [a, b, c, d]; },
    'setPerspective(FFFF)V': (s, a, b, c, d) => { s.mode = 50; s.p = [a, b, c, d]; },
    [`setGeneric(${T})V`]: (s, t) => { s.mode = 48; s.gm = need(t).m.slice(); },
    'getProjection([F)I': (s, a) => { if (a !== null && s.mode !== 48) fill(a, s.p); return s.mode; },
    [`getProjection(${T})I`]: (s, t) => { if (t !== null) t.$m.m = s.proj().slice(); return s.mode; },
  });
  def('Light', 'Node', {
    '()V': () => new Light(),
    ...props([['Mode', 'I', 'mode'], ['Color', 'I', 'color'], ['Intensity', 'F', 'intensity'], ['SpotAngle', 'F', 'angle'], ['SpotExponent', 'F', 'exp']]),
    'setAttenuation(FFF)V': (s, a, b, c) => { s.att = [a, b, c]; },
    'getConstantAttenuation()F': (s) => s.att[0], 'getLinearAttenuation()F': (s) => s.att[1], 'getQuadraticAttenuation()F': (s) => s.att[2],
  });
  const VB = L('VertexBuffer'), IB = L('IndexBuffer'), AP = L('Appearance');
  const apps = (a, n) => { const r = a === null ? [] : uArr(a); while (r.length < n) r.push(null); return r; };
  def('Mesh', 'Node', {
    [`(${VB}${IB}${AP})V`]: (v, i, a) => new Mesh(need(v), [need(i)], [u(a)]),
    [`(${VB}[${IB}[${AP})V`]: (v, i, a) => { const l = uArr(i); return new Mesh(need(v), l, apps(a, l.length)); },
    [`setAppearance(I${AP})V`]: (s, i, a) => { if (i < 0 || i >= s.apps.length) throw IOB(); s.apps[i] = u(a); },
    [`getAppearance(I)${AP}`]: (s, i) => { if (i < 0 || i >= s.apps.length) throw IOB(); return w(s.apps[i]); },
    [`getIndexBuffer(I)${IB}`]: (s, i) => { if (i < 0 || i >= s.ibs.length) throw IOB(); return w(s.ibs[i]); },
    [`getVertexBuffer()${VB}`]: (s) => w(s.vb),
    'getSubmeshCount()I': (s) => s.ibs.length,
  });
  def('SkinnedMesh', 'Mesh', {
    [`(${VB}${IB}${AP}${L('Group')})V`]: (v, i, a, g) => new SkinnedMesh(need(v), [need(i)], [u(a)], need(g)),
    [`(${VB}[${IB}[${AP}${L('Group')})V`]: (v, i, a, g) => { const l = uArr(i); return new SkinnedMesh(need(v), l, apps(a, l.length), need(g)); },
    [`getSkeleton()${L('Group')}`]: (s) => w(s.skel),
    [`addTransform(${L('Node')}III)V`]: (s, n, wt, f, c) => s.addBone(need(n), wt, f, c),
    [`getBoneTransform(${L('Node')}${T})V`]: (s, n, t) => { const b = s.bones.find(x => x.node === u(n)); if (b) need(t).m = b.rest.slice(); },
  });
  def('MorphingMesh', 'Mesh', {
    [`(${VB}[${VB}${IB}${AP})V`]: (v, m, i, a) => new MorphingMesh(need(v), uArr(m), [need(i)], [u(a)]),
    [`(${VB}[${VB}[${IB}[${AP})V`]: (v, m, i, a) => { const l = uArr(i); return new MorphingMesh(need(v), uArr(m), l, apps(a, l.length)); },
    'getMorphTargetCount()I': (s) => s.targets.length, [`getMorphTarget(I)${VB}`]: (s, i) => { if (i < 0 || i >= s.targets.length) throw IOB(); return w(s.targets[i]); },
    'setWeights([F)V': (s, a) => { if (a.length < s.targets.length) throw IAE(); s.weights = Array.from(a).slice(0, s.targets.length); }, 'getWeights([F)V': (s, a) => fill(a, s.weights),
  });
  const cropOf = { 'setCrop(IIII)V': (s, x, y, cw, ch) => { s.crop = [x, y, cw, ch]; }, 'getCropX()I': (s) => s.crop[0], 'getCropY()I': (s) => s.crop[1], 'getCropWidth()I': (s) => s.crop[2], 'getCropHeight()I': (s) => s.crop[3] };
  def('Sprite3D', 'Node', {
    [`(Z${L('Image2D')}${AP})V`]: (z, i, a) => new Sprite3D(!!z, need(i), u(a)), 'isScaled()Z': (s) => s.scaled, ...refProp('Appearance', 'Appearance', 'app'),
    [`setImage(${L('Image2D')})V`]: (s, i) => s.setImage(need(i)), [`getImage()${L('Image2D')}`]: (s) => w(s.image), ...cropOf,
  });
  def('Appearance', 'Object3D', {
    '()V': () => new Appearance(), ...props([['Layer', 'I', 'layer']]), ...refProp('Fog', 'Fog', 'fog'), ...refProp('PolygonMode', 'PolygonMode', 'poly'), ...refProp('CompositingMode', 'CompositingMode', 'comp'), ...refProp('Material', 'Material', 'mat'),
    [`setTexture(I${L('Texture2D')})V`]: (s, i, t) => { if (i < 0) throw IOB(); if (i < 2) s.tex[i] = u(t); }, [`getTexture(I)${L('Texture2D')}`]: (s, i) => { if (i < 0) throw IOB(); return w(s.tex[i]); },
  });
  def('Material', 'Object3D', {
    '()V': () => new Material(), ...props([['Shininess', 'F', 'shin'], ['VertexColorTrackingEnable', 'Z', 'track', 'isVertexColorTrackingEnabled']]),
    'setColor(II)V': (s, t, c) => { if (t & 1024) s.ambient = c & 0xffffff; if (t & 2048) s.diffuse = c; if (t & 4096) s.emissive = c & 0xffffff; if (t & 8192) s.specular = c & 0xffffff; },
    'getColor(I)I': (s, t) => t === 1024 ? s.ambient : t === 2048 ? s.diffuse : t === 4096 ? s.emissive : s.specular,
  });
  def('CompositingMode', 'Object3D', {
    '()V': () => new CompositingMode(),
    ...props([['Blending', 'I', 'blend'], ['AlphaThreshold', 'F', 'thr'], ['AlphaWriteEnable', 'Z', 'aw', 'isAlphaWriteEnabled'], ['ColorWriteEnable', 'Z', 'cw', 'isColorWriteEnabled'], ['DepthWriteEnable', 'Z', 'dw', 'isDepthWriteEnabled'], ['DepthTestEnable', 'Z', 'dt', 'isDepthTestEnabled']]),
    'setDepthOffset(FF)V': (s, a, b) => { s.df = a; s.du = b; }, 'getDepthOffsetFactor()F': (s) => s.df, 'getDepthOffsetUnits()F': (s) => s.du,
  });
  def('PolygonMode', 'Object3D', {
    '()V': () => new PolygonMode(),
    ...props([['Culling', 'I', 'cull'], ['Winding', 'I', 'wind'], ['Shading', 'I', 'shade'], ['TwoSidedLightingEnable', 'Z', 'two', 'isTwoSidedLightingEnabled'], ['LocalCameraLightingEnable', 'Z', 'local', 'isLocalCameraLightingEnabled'], ['PerspectiveCorrectionEnable', 'Z', 'persp', 'isPerspectiveCorrectionEnabled']]),
  });
  def('Fog', 'Object3D', {
    '()V': () => new Fog(), ...props([['Mode', 'I', 'mode'], ['Density', 'F', 'density'], ['Color', 'I', 'color']]),
    'setLinear(FF)V': (s, a, b) => { s.near = a; s.far = b; }, 'getNearDistance()F': (s) => s.near, 'getFarDistance()F': (s) => s.far,
  });
  const b8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.length);
  const mkImage = (f, iw, ih, mut) => { if (!BPP[f] || iw <= 0 || ih <= 0) throw IAE('Image2D'); return new Image2D(f, iw, ih, mut); };
  def('Image2D', 'Object3D', {
    '(ILjava/lang/Object;)V': (f, o) => {
      if (o === null) throw NPE();
      if (!o.$canvas) throw IAE('Image2D');
      const im = mkImage(f, o.$canvas.width, o.$canvas.height, false); im.putArgb(pixelsOf(o.$canvas)); return im;
    },
    '(III)V': (f, iw, ih) => { const im = mkImage(f, iw, ih, true); im.data.fill(255); return im; },
    '(III[B)V': (f, iw, ih, px) => { const im = mkImage(f, iw, ih, false); if (px.length < iw * ih * BPP[f]) throw IAE(); im.put(0, 0, iw, ih, b8(px)); return im; },
    '(III[B[B)V': (f, iw, ih, px, pal) => { const im = mkImage(f, iw, ih, false); im.put(0, 0, iw, ih, b8(px), b8(pal)); return im; },
    'set(IIII[B)V': (s, x, y, iw, ih, px) => { if (x < 0 || y < 0 || x + iw > s.w || y + ih > s.h || px.length < iw * ih * BPP[s.fmt]) throw IAE(); s.put(x, y, iw, ih, b8(px)); },
    'isMutable()Z': (s) => s.mutable, 'getFormat()I': (s) => s.fmt, 'getWidth()I': (s) => s.w, 'getHeight()I': (s) => s.h,
  });
  def('Texture2D', 'Transformable', {
    [`(${L('Image2D')})V`]: (i) => new Texture2D(need(i)), [`setImage(${L('Image2D')})V`]: (s, i) => { s.image = need(i); }, [`getImage()${L('Image2D')}`]: (s) => w(s.image),
    'setFiltering(II)V': (s, l, i) => { s.lf = l; s.imf = i; }, 'getLevelFilter()I': (s) => s.lf, 'getImageFilter()I': (s) => s.imf,
    'setWrapping(II)V': (s, a, b) => { s.ws = a; s.wt = b; }, 'getWrappingS()I': (s) => s.ws, 'getWrappingT()I': (s) => s.wt, ...props([['Blending', 'I', 'func'], ['BlendColor', 'I', 'blendColor']]),
  });
  def('Background', 'Object3D', {
    '()V': () => new Background(), ...props([['Color', 'I', 'color'], ['ColorClearEnable', 'Z', 'cc', 'isColorClearEnabled'], ['DepthClearEnable', 'Z', 'dc', 'isDepthClearEnabled']]),
    [`setImage(${L('Image2D')})V`]: (s, i) => s.setImage(u(i)), [`getImage()${L('Image2D')}`]: (s) => w(s.image),
    'setImageMode(II)V': (s, a, b) => { s.mx = a; s.my = b; }, 'getImageModeX()I': (s) => s.mx, 'getImageModeY()I': (s) => s.my, ...cropOf,
  });
  const setVA = (s, first, n, src) => { if (src === null) throw NPE(); if (first < 0 || n < 0 || first + n > s.n) throw IOB(); if (src.length < n * s.c) throw IAE(); s.data.set(src.subarray(0, n * s.c), first * s.c); s.ver++; };
  const getVA = (s, first, n, dst) => { if (dst === null) throw NPE(); if (first < 0 || n < 0 || first + n > s.n) throw IOB(); dst.set(s.data.subarray(first * s.c, (first + n) * s.c)); };
  def('VertexArray', 'Object3D', {
    '(III)V': (n, c, z) => { if (n < 1 || n > 65535 || c < 2 || c > 4 || z < 1 || z > 2) throw IAE(); return new VertexArray(n, c, z); },
    'set(II[B)V': setVA, 'set(II[S)V': setVA, 'get(II[B)V': getVA, 'get(II[S)V': getVA, 'getVertexCount()I': (s) => s.n, 'getComponentCount()I': (s) => s.c, 'getComponentType()I': (s) => s.size,
  });
  const VA = L('VertexArray');
  const bias3 = (b, n) => { const r = [0, 0, 0]; if (b !== null) for (let i = 0; i < n && i < b.length; i++) r[i] = b[i]; return r; };
  const outSB = (a, sc, bi, n) => { if (a !== null) { a[0] = sc; for (let i = 0; i < n && i + 1 < a.length; i++) a[i + 1] = bi[i]; } };
  def('VertexBuffer', 'Object3D', {
    '()V': () => new VertexBuffer(),
    [`setPositions(${VA}F[F)V`]: (s, a, sc, b) => { s.pos = u(a); s.posScale = sc; s.posBias = bias3(b, 3); }, [`getPositions([F)${VA}`]: (s, a) => { if (s.pos) outSB(a, s.posScale, s.posBias, 3); return w(s.pos); },
    ...refProp('Normals', 'VertexArray', 'nrm'), ...refProp('Colors', 'VertexArray', 'col'), ...props([['DefaultColor', 'I', 'color']]),
    [`setTexCoords(I${VA}F[F)V`]: (s, i, a, sc, b) => { if (i < 0) throw IOB(); if (i < 2) s.tc[i] = a === null ? null : { a: a.$m, scale: sc, bias: bias3(b, a.$m.c) }; },
    [`getTexCoords(I[F)${VA}`]: (s, i, a) => { const t = s.tc[i]; if (!t) return null; outSB(a, t.scale, t.bias, t.a.c); return w(t.a); },
    'getVertexCount()I': (s) => s.pos ? s.pos.n : s.nrm ? s.nrm.n : 0,
  });
  def('IndexBuffer', 'Object3D', { 'getIndexCount()I': (s) => s.tris.length, 'getIndices([I)V': (s, a) => { if (a.length < s.tris.length) throw IAE(); a.set(s.tris); } }, { abstract: true });
  const strips = (get, max, l) => { if (l === null) throw NPE(); let n = 0; for (const x of l) { if (x < 3) throw IAE(); n += x; } if (n > max) throw IAE(); return new TriangleStripArray(get, l); };
  def('TriangleStripArray', 'IndexBuffer', { '([I[I)V': (a, l) => { if (a === null) throw NPE(); const c = a.slice(); return strips(i => c[i], a.length, l); }, '(I[I)V': (f, l) => strips(i => f + i, 65536, l) });
  def('AnimationController', 'Object3D', {
    '()V': () => new AnimationController(), 'setActiveInterval(II)V': (s, a, b) => { s.start = a; s.end = b; }, 'getActiveIntervalStart()I': (s) => s.start, 'getActiveIntervalEnd()I': (s) => s.end,
    'setSpeed(FI)V': (s, v, t) => { s.refSeq = s.position(t); s.refWorld = t; s.speed = v; }, 'getSpeed()F': (s) => s.speed, 'setPosition(FI)V': (s, q, t) => { s.refSeq = q; s.refWorld = t; }, 'getPosition(I)F': (s, t) => s.position(t),
    ...props([['Weight', 'F', 'weight']]), 'getRefWorldTime()I': (s) => s.refWorld,
  });
  def('AnimationTrack', 'Object3D', {
    [`(${L('KeyframeSequence')}I)V`]: (k, p) => new AnimationTrack(need(k), p), ...refProp('Controller', 'AnimationController', 'controller'),
    [`getKeyframeSequence()${L('KeyframeSequence')}`]: (s) => w(s.seq), 'getTargetProperty()I': (s) => s.prop,
  });
  def('KeyframeSequence', 'Object3D', {
    '(III)V': (n, c, t) => { if (n < 1 || c < 1) throw IAE(); return new KeyframeSequence(n, c, t); },
    'setKeyframe(II[F)V': (s, i, t, v) => { if (i < 0 || i >= s.n) throw IOB(); s.times[i] = t; for (let k = 0; k < s.c; k++) s.vals[i][k] = v[k]; if (s.type === 177 || s.type === 179) s.vals[i].set(qnorm(s.vals[i])); },
    'getKeyframe(I[F)I': (s, i, v) => { if (i < 0 || i >= s.n) throw IOB(); if (v !== null) fill(v, s.vals[i]); return s.times[i]; },
    'getKeyframeCount()I': (s) => s.n, 'getComponentCount()I': (s) => s.c, 'getInterpolationType()I': (s) => s.type, ...props([['Duration', 'I', 'dur'], ['RepeatMode', 'I', 'repeat']]),
    'setValidRange(II)V': (s, a, b) => { s.first = a; s.last = b; }, 'getValidRangeFirst()I': (s) => s.first, 'getValidRangeLast()I': (s) => s.last,
  });
  const post = (f) => (s, ...a) => { s.m = mul(s.m, f(...a)); };
  def('Transform', null, {
    '()V': () => new Transform(), [`(${T})V`]: (t) => new Transform(need(t).m.slice()), 'setIdentity()V': (s) => { s.m = ident(); },
    [`set(${T})V`]: (s, t) => { s.m = need(t).m.slice(); }, 'set([F)V': (s, a) => { if (a === null) throw NPE(); if (a.length < 16) throw IAE(); s.m = Float32Array.from(a.subarray(0, 16)); }, 'get([F)V': (s, a) => fill(a, s.m),
    'invert()V': (s) => { const i = invert(s.m); if (!i) throw vm.throwNew('java/lang/ArithmeticException', 'singular matrix'); s.m = i; },
    'transpose()V': (s) => { const m = s.m; s.m = new Float32Array([m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]); },
    [`postMultiply(${T})V`]: (s, t) => { s.m = mul(s.m, need(t).m); }, 'postScale(FFF)V': post(matS), 'postTranslate(FFF)V': post(matT),
    'postRotate(FFFF)V': post((a, x, y, z) => matQ(qaxis(a, x, y, z))), 'postRotateQuat(FFFF)V': post((x, y, z, q) => matQ(qnorm([x, y, z, q]))),
    'transform([F)V': (s, a) => { if (a === null) throw NPE(); if (a.length % 4) throw IAE(); for (let i = 0; i < a.length; i += 4) a.set(xform(s.m, a[i], a[i + 1], a[i + 2], a[i + 3]), i); },
    [`transform(${VA}[FZ)V`]: (s, va, out, W) => { const a = need(va); for (let i = 0; i < a.n; i++) out.set(xform(s.m, a.data[i * a.c], a.data[i * a.c + 1], a.c > 2 ? a.data[i * a.c + 2] : 0, W ? 1 : 0), i * 4); },
  });
  const hit = (f, d) => (t, self) => self.$hit ? f(self.$hit) : d;
  defs[P + 'RayIntersection'] = { super: 'java/lang/Object', methods: {
    '<init>()V': () => {}, [`getIntersected()${L('Node')}`]: hit(h => w(h.node), null), 'getSubmeshIndex()I': hit(h => h.sub, 0), 'getDistance()F': hit(h => Math.fround(h.dist), 0),
    'getNormalX()F': hit(h => Math.fround(h.normal[0]), 0), 'getNormalY()F': hit(h => Math.fround(h.normal[1]), 0), 'getNormalZ()F': hit(h => Math.fround(h.normal[2]), 1),
    'getTextureS(I)F': (t, self, i) => self.$hit && i < 2 ? Math.fround(self.$hit.st[i][0]) : 0, 'getTextureT(I)F': (t, self, i) => self.$hit && i < 2 ? Math.fround(self.$hit.st[i][1]) : 0,
    'getRay([F)V': (t, self, a) => fill(a, self.$hit ? self.$hit.ray : [0, 0, 0, 0, 0, 1]),
  } };

  // ------------------------------------------------------------------ Loader
  const load = async (bytes, base) => {
    if (isM3G(bytes)) return parseM3G(bytes, async (uri) => {
      const n = uri[0] === '/' ? uri : base + uri, b = host.getResource(n);
      return b ? load(b, n.slice(0, n.lastIndexOf('/') + 1)) : null;
    });
    const c = await host.decodeImage(bytes);
    if (!c) throw vm.throwNew('java/io/IOException', 'not an M3G file');
    const px = pixelsOf(c), im = new Image2D(px.some(p => (p >>> 24) !== 255) ? 100 : 99, c.width, c.height, false);
    im.putArgb(px);
    return [im];
  };
  def('Loader', null, {
    [`static load(Ljava/lang/String;)[${L('Object3D')}`]: (name) => {
      if (name === null) throw NPE();
      const b = host.getResource(name);
      if (!b) throw vm.throwNew('java/io/IOException', name);
      return new Async(load(b, name.slice(0, name.lastIndexOf('/') + 1)).then(a => wArr('Object3D', a)));
    },
    [`static load([BI)[${L('Object3D')}`]: (a, off) => {
      if (a === null) throw NPE();
      if (off < 0 || off >= a.length) throw IOB();
      return new Async(load(b8(a).slice(off), '/').then(r => wArr('Object3D', r)));
    },
  });

  // ------------------------------------------------------------------ Graphics3D
  let instance = null;
  const g3 = { target: null, tobj: null, vp: [0, 0, 0, 0], camera: null, view: ident(), camM: ident(), lights: [], near: 0, far: 1, hints: 0, depth: true };
  const inv = (m) => invert(m) || ident();
  const bind = (o, depth, hints) => {
    if (o === null) throw NPE();
    if (g3.target) release();
    let gs = o.$g, img = null;
    if (!gs) {
      img = o.$m;
      if (!(img instanceof Image2D)) throw IAE('bindTarget');
      const c = host.createCanvas(img.w, img.h), ctx = c.getContext('2d'), id = ctx.createImageData(img.w, img.h);
      id.data.set(img.data); ctx.putImageData(id, 0, 0);
      gs = { canvas: c, ctx, tx: 0, ty: 0, cx: 0, cy: 0, cw: img.w, ch: img.h };
    }
    g3.target = { gs, img }; g3.tobj = o; g3.depth = !!depth; g3.hints = hints;
    g3.vp = [gs.cx - gs.tx, gs.cy - gs.ty, gs.cw, gs.ch];
    R().begin(gs.canvas, [gs.cx, gs.cy, gs.cw, gs.ch]);
    R().setViewport(gs.cx, gs.cy, gs.cw, gs.ch);
  };
  const release = () => {
    const t = g3.target;
    if (!t) return;
    g3.target = null; g3.tobj = null;
    const { gs, img } = t, ctx = gs.ctx;
    ctx.restore(); ctx.save();
    R().end(ctx);
    ctx.$owner = null; gs.dirty = true;
    gs.canvas.$ver = (gs.canvas.$ver || 0) + 1;
    if (img) { img.data.set(ctx.getImageData(0, 0, img.w, img.h).data); img.ver++; }
  };
  const lightOf = (l, m) => ({ l, m });
  const immediate = () => ({ view: g3.view, proj: g3.camera ? g3.camera.proj() : ident(), scope: g3.camera ? g3.camera.scope : -1, lights: g3.lights.filter(x => x && x.l.visible), near: g3.near, far: g3.far });
  const collect = (node, m, alpha, out, lights) => {
    if (!node.visible) return;
    const a = alpha * node.alpha;
    if (lights && node instanceof Light) lights.push(lightOf(node, m));
    else if (node instanceof Mesh) { if (node.vb && node.vb.pos) node.ibs.forEach((ib, i) => { const ap = node.apps[i]; if (ap && ib) out.push({ vb: node.vb, ib, app: ap, m, alpha: a, scope: node.scope, node }); }); } else if (node instanceof Sprite3D) { if (node.app && node.image) out.push({ sprite: node, app: node.app, m, alpha: a, scope: node.scope }); }
    for (const k of node.kids()) collect(k, mul(m, k.composite()), a, out, lights);
  };
  const order = (list) => {
    list.forEach((x, i) => { x.key = x.app.layer * 2 + (x.app.comp && x.app.comp.blend !== 68 ? 1 : 0); x.i = i; });
    return list.sort((a, b) => a.key - b.key || a.i - b.i);
  };
  const needTarget = () => { if (!g3.target) throw vm.throwNew('java/lang/IllegalStateException', 'no target'); };
  defs[P + 'Graphics3D'] = { super: 'java/lang/Object', methods: {
    [`static getInstance()${L('Graphics3D')}`]: () => { R(); return instance || (instance = new JObject(vm.loadClass(P + 'Graphics3D'))); },
    'static getProperties()Ljava/util/Hashtable;': () => hashtable([...['supportAntialiasing', 'supportTrueColor', 'supportDithering', 'supportMipmapping', 'supportPerspectiveCorrection', 'supportLocalCameraLighting'].map(k => [k, box('Boolean', 1)]),
      ...Object.entries({ maxLights: 8, maxViewportWidth: 1024, maxViewportHeight: 1024, maxViewportDimension: 1024, maxTextureDimension: 1024, maxSpriteCropDimension: 1024, maxTransformsPerVertex: 4, numTextureUnits: 2 }).map(([k, v]) => [k, box('Integer', v)])]),
    'bindTarget(Ljava/lang/Object;)V': (t, s, o) => bind(o, true, 0), 'bindTarget(Ljava/lang/Object;ZI)V': (t, s, o, d, h) => bind(o, d, h), 'releaseTarget()V': () => release(),
    'getTarget()Ljava/lang/Object;': () => g3.tobj, 'isDepthBufferEnabled()Z': () => g3.depth, 'getHints()I': () => g3.hints,
    'setViewport(IIII)V': (t, s, x, y, vw, vh) => { if (vw <= 0 || vh <= 0) throw IAE(); g3.vp = [x, y, vw, vh]; if (g3.target) R().setViewport(x + g3.target.gs.tx, y + g3.target.gs.ty, vw, vh); },
    'getViewportX()I': () => g3.vp[0], 'getViewportY()I': () => g3.vp[1], 'getViewportWidth()I': () => g3.vp[2], 'getViewportHeight()I': () => g3.vp[3],
    'setDepthRange(FF)V': (t, s, a, b) => { g3.near = a; g3.far = b; }, 'getDepthRangeNear()F': () => g3.near, 'getDepthRangeFar()F': () => g3.far,
    [`clear(${L('Background')})V`]: (t, s, b) => { needTarget(); R().clear(u(b)); },
    [`render(${L('World')})V`]: (t, s, wo) => {
      const W = need(wo); needTarget();
      const c = W.camera;
      if (!c) throw vm.throwNew('java/lang/IllegalStateException', 'no active camera');
      const items = [], lights = [];
      for (const k of W.children) collect(k, k.composite(), W.alpha, items, lights);
      R().clear(W.background);
      g3.camera = c; g3.camM = c.toTop(W); g3.view = inv(g3.camM); g3.lights = lights;
      R().draw(order(W.visible ? items : []), { ...immediate(), lights });
    },
    [`render(${L('Node')}${T})V`]: (t, s, n, tr) => { const items = []; collect(need(n), tr === null ? ident() : tr.$m.m, 1, items, null); needTarget(); R().draw(order(items), immediate()); },
    [`render(${VB}${IB}${AP}${T})V`]: (t, s, v, i, a, tr) => { needTarget(); R().draw([{ vb: need(v), ib: need(i), app: need(a), m: tr === null ? ident() : tr.$m.m, alpha: 1, scope: -1 }], immediate()); },
    [`render(${VB}${IB}${AP}${T}I)V`]: (t, s, v, i, a, tr, sc) => { needTarget(); R().draw([{ vb: need(v), ib: need(i), app: need(a), m: tr === null ? ident() : tr.$m.m, alpha: 1, scope: sc }], immediate()); },
    [`setCamera(${L('Camera')}${T})V`]: (t, s, c, tr) => { g3.camera = u(c); g3.camM = tr === null ? ident() : tr.$m.m.slice(); g3.view = inv(g3.camM); },
    [`getCamera(${T})${L('Camera')}`]: (t, s, tr) => { if (tr !== null) tr.$m.m = g3.camM.slice(); return w(g3.camera); },
    [`addLight(${L('Light')}${T})I`]: (t, s, l, tr) => { g3.lights.push(lightOf(need(l), tr === null ? ident() : tr.$m.m.slice())); return g3.lights.length - 1; },
    [`setLight(I${L('Light')}${T})V`]: (t, s, i, l, tr) => { if (i < 0 || i >= g3.lights.length) throw IOB(); g3.lights[i] = l === null ? null : lightOf(l.$m, tr === null ? ident() : tr.$m.m.slice()); },
    'resetLights()V': () => { g3.lights = []; }, 'getLightCount()I': () => g3.lights.length,
    [`getLight(I${T})${L('Light')}`]: (t, s, i, tr) => { const x = g3.lights[i]; if (!x) return null; if (tr !== null) tr.$m.m = x.m.slice(); return w(x.l); },
  } };

  vm.defineClasses(defs);
  return { destroy() { if (renderer) renderer.destroy(); renderer = null; } };
}
