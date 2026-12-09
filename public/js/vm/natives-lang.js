// Native methods for java.lang, java.util and java.io.
import { JObject, Async, CallJava } from './jvm.js';

const L1 = new TextDecoder('utf-8', { fatal: true });
const L2 = new TextDecoder('utf-8');
let cp1251Dec = null;
try { cp1251Dec = new TextDecoder('windows-1251'); } catch (e) { /* not supported */ }
let cp1251Enc = null;

export function charsToString(a, off, len) {
  let s = '';
  for (let i = 0; i < len; i += 8192) s += String.fromCharCode.apply(null, a.subarray(off + i, off + Math.min(len, i + 8192)));
  return s;
}

function u8(a, off, len) { return new Uint8Array(a.buffer, a.byteOffset + off, len); }

function normEnc(enc) {
  const e = String(enc).toUpperCase().replace(/[_\s]/g, '-');
  if (e === 'UTF-8' || e === 'UTF8') return 'utf8';
  if (e === 'ISO-8859-1' || e === 'ISO8859-1' || e === 'LATIN1' || e === 'US-ASCII' || e === 'ASCII' || e === 'ISO-LATIN-1') return 'latin1';
  if (e === 'UTF-16BE' || e === 'UTF-16' || e === 'UNICODEBIGUNMARKED' || e === 'UCS-2') return 'utf16be';
  if (e === 'UTF-16LE') return 'utf16le';
  if (e === 'WINDOWS-1251' || e === 'CP1251' || e === 'CP-1251' || e === 'WIN1251') return 'cp1251';
  return null;
}

export function decodeBytes(vm, bytes, enc) {
  const kind = enc == null ? 'default' : normEnc(enc);
  if (kind === null) throw vm.throwNew('java/io/UnsupportedEncodingException', enc);
  switch (kind) {
    case 'default':
      try { return L1.decode(bytes); } catch (e) { return charsToString(bytes, 0, bytes.length); }
    case 'utf8': return L2.decode(bytes);
    case 'latin1': return charsToString(bytes, 0, bytes.length);
    case 'cp1251': return cp1251Dec ? cp1251Dec.decode(bytes) : charsToString(bytes, 0, bytes.length);
    case 'utf16be': case 'utf16le': {
      let s = '';
      const be = kind === 'utf16be';
      for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(be ? (bytes[i] << 8) | bytes[i + 1] : bytes[i] | (bytes[i + 1] << 8));
      return s;
    }
  }
}

export function encodeString(vm, s, enc) {
  const kind = enc == null ? 'utf8' : normEnc(enc);
  if (kind === null) throw vm.throwNew('java/io/UnsupportedEncodingException', enc);
  let out;
  switch (kind) {
    case 'utf8': out = new TextEncoder().encode(s); break;
    case 'latin1': out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); break;
    case 'utf16be': case 'utf16le':
      out = new Uint8Array(s.length * 2);
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (kind === 'utf16be') { out[i * 2] = c >> 8; out[i * 2 + 1] = c; } else { out[i * 2] = c; out[i * 2 + 1] = c >> 8; }
      }
      break;
    case 'cp1251':
      if (!cp1251Enc) {
        cp1251Enc = new Map();
        if (cp1251Dec) { const all = new Uint8Array(128).map((_, i) => i + 128); const d = cp1251Dec.decode(all); for (let i = 0; i < d.length; i++) cp1251Enc.set(d.charCodeAt(i), i + 128); }
      }
      out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[i] = c < 128 ? c : (cp1251Enc.get(c) || 63); }
      break;
  }
  return vm.wrapArray('B', new Int8Array(out.buffer, out.byteOffset, out.length));
}

export function javaString(vm, s) { return s; }

// Java's Double.toString / Float.toString formatting
export function numToString(v, isFloat) {
  if (v !== v) return 'NaN';
  if (v === Infinity) return 'Infinity';
  if (v === -Infinity) return '-Infinity';
  if (v === 0) return 1 / v < 0 ? '-0.0' : '0.0';
  let s;
  if (isFloat) {
    for (let p = 1; p <= 9; p++) { s = v.toPrecision(p); if (Math.fround(parseFloat(s)) === v) break; }
    s = String(parseFloat(s));
  } else s = String(v);
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e7) {
    if (s.indexOf('e') >= 0) s = parseFloat(s).toFixed(20).replace(/0+$/, '');
    if (s.indexOf('.') < 0) s += '.0';
    if (s.endsWith('.')) s += '0';
    return s;
  }
  const [m, e] = parseFloat(s).toExponential().split('e');
  return (m.indexOf('.') < 0 ? m + '.0' : m) + 'E' + (e[0] === '+' ? e.slice(1) : e);
}

function parseIntJava(vm, s, radix, bits) {
  if (s === null) throw vm.throwNew('java/lang/NumberFormatException', 'null');
  if (radix < 2 || radix > 36) throw vm.throwNew('java/lang/NumberFormatException', 'radix ' + radix);
  let i = 0, neg = false;
  if (s.length === 0) throw vm.throwNew('java/lang/NumberFormatException', '');
  if (s[0] === '-' || s[0] === '+') { neg = s[0] === '-'; i = 1; }
  if (i >= s.length) throw vm.throwNew('java/lang/NumberFormatException', s);
  if (bits === 32) {
    let r = 0;
    for (; i < s.length; i++) {
      const d = digitOf(s.charCodeAt(i), radix);
      if (d < 0) throw vm.throwNew('java/lang/NumberFormatException', s);
      r = r * radix + d;
      if (r > 2147483648) throw vm.throwNew('java/lang/NumberFormatException', s);
    }
    if (neg) r = -r;
    if (r > 2147483647 || r < -2147483648) throw vm.throwNew('java/lang/NumberFormatException', s);
    return r | 0;
  }
  let r = 0n;
  const R = BigInt(radix);
  for (; i < s.length; i++) {
    const d = digitOf(s.charCodeAt(i), radix);
    if (d < 0) throw vm.throwNew('java/lang/NumberFormatException', s);
    r = r * R + BigInt(d);
    if (r > 9223372036854775808n) throw vm.throwNew('java/lang/NumberFormatException', s);
  }
  if (neg) r = -r;
  if (r > 9223372036854775807n) throw vm.throwNew('java/lang/NumberFormatException', s);
  return r;
}

function digitOf(c, radix) {
  let d = -1;
  if (c >= 48 && c <= 57) d = c - 48;
  else if (c >= 97 && c <= 122) d = c - 87;
  else if (c >= 65 && c <= 90) d = c - 55;
  return d < radix ? d : -1;
}

const FLOAT_RE = /^[+-]?(NaN|Infinity|((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?))[fFdD]?$/;
function parseFloatJava(vm, s) {
  if (s === null) throw vm.throwNew('java/lang/NullPointerException');
  const t = s.trim();
  if (!FLOAT_RE.test(t)) throw vm.throwNew('java/lang/NumberFormatException', s);
  return parseFloat(t.replace(/[fFdD]$/, ''));
}

export function javaHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

function decodeModifiedUTF8(vm, b) {
  let s = '';
  for (let i = 0; i < b.length;) {
    const x = b[i++] & 0xff;
    if (x < 0x80) s += String.fromCharCode(x);
    else if ((x & 0xe0) === 0xc0) {
      if (i >= b.length) throw vm.throwNew('java/io/UTFDataFormatException');
      s += String.fromCharCode(((x & 0x1f) << 6) | (b[i++] & 0x3f));
    } else if ((x & 0xf0) === 0xe0) {
      if (i + 1 >= b.length) throw vm.throwNew('java/io/UTFDataFormatException');
      const y = b[i++], z = b[i++];
      s += String.fromCharCode(((x & 0x0f) << 12) | ((y & 0x3f) << 6) | (z & 0x3f));
    } else throw vm.throwNew('java/io/UTFDataFormatException');
  }
  return s;
}

function encodeModifiedUTF8(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 1 && c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return out;
}

export function langNatives(vm, env) {
  const NPE = () => vm.throwNew('java/lang/NullPointerException');
  const SIOOBE = (i) => vm.throwNew('java/lang/StringIndexOutOfBoundsException', String(i));
  const AIOOBE = (i) => vm.throwNew('java/lang/ArrayIndexOutOfBoundsException', String(i));
  const charArray = (s) => { const a = new Uint16Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return vm.wrapArray('C', a); };
  const sbOf = (o) => o.$s;
  let dateTimeSlot = -1;
  const outBuf = ['', ''];

  const n = {
    // ---------------- Object
    'java/lang/Object.getClass()Ljava/lang/Class;': (t, o) => vm.classObject(vm.classOf(o)),
    'java/lang/Object.hashCode()I': (t, o) => typeof o === 'string' ? javaHash(o) : vm.hashCode(o),
    'java/lang/Object.clone()Ljava/lang/Object;': (t, o) => {
      if (o.cls.isArray) { const c = o.slice(); c.cls = o.cls; return c; }
      const c = new JObject(o.cls); c.f = o.f.slice(); return c;
    },
    'java/lang/Object.notify()V': (t, o) => vm.notify(t, o, false),
    'java/lang/Object.notifyAll()V': (t, o) => vm.notify(t, o, true),
    'java/lang/Object.wait(J)V': (t, o, ms) => vm.wait(t, o, Number(ms)),

    // ---------------- Class
    'java/lang/Class.forName(Ljava/lang/String;)Ljava/lang/Class;': (t, name) => {
      if (name === null) throw NPE();
      let c;
      try { c = vm.loadClass(name.replace(/\./g, '/')); } catch (e) { throw vm.throwNew('java/lang/ClassNotFoundException', name); }
      const obj = vm.classObject(c);
      if (c.state === 2) return obj;
      const id = vm.classClass.methods.get('id(Ljava/lang/Object;)Ljava/lang/Object;');
      return new CallJava(id, [obj], v => v, c);
    },
    'java/lang/Class.newInstance()Ljava/lang/Object;': (t, co) => {
      const c = co.$cls;
      if (c.isInterface || c.isArray || (c.access & 0x400)) throw vm.throwNew('java/lang/InstantiationException', c.javaName);
      const ctor = c.methods.get('<init>()V');
      if (!ctor) throw vm.throwNew('java/lang/InstantiationException', c.javaName);
      if (ctor.access & 2) throw vm.throwNew('java/lang/IllegalAccessException', c.javaName);
      const o = new JObject(c);
      return new CallJava(ctor, [o], () => o, c.state === 2 ? null : c);
    },
    'java/lang/Class.isInstance(Ljava/lang/Object;)Z': (t, co, o) => o !== null && vm.instanceOf(o, co.$cls),
    'java/lang/Class.isAssignableFrom(Ljava/lang/Class;)Z': (t, co, other) => { if (other === null) throw NPE(); return vm.isAssignable(other.$cls, co.$cls); },
    'java/lang/Class.isInterface()Z': (t, co) => co.$cls.isInterface,
    'java/lang/Class.isArray()Z': (t, co) => co.$cls.isArray,
    'java/lang/Class.getName()Ljava/lang/String;': (t, co) => co.$cls.javaName,
    'java/lang/Class.getResource0(Ljava/lang/String;)[B': (t, name) => {
      const b = env.getResource(name);
      if (!b) return null;
      return vm.wrapArray('B', new Int8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
    },

    // ---------------- String
    'java/lang/String.<init>()V': () => '',
    'java/lang/String.<init>(Ljava/lang/String;)V': (t, _, s) => { if (s === null) throw NPE(); return s; },
    'java/lang/String.<init>([C)V': (t, _, a) => { if (a === null) throw NPE(); return charsToString(a, 0, a.length); },
    'java/lang/String.<init>([CII)V': (t, _, a, off, len) => {
      if (a === null) throw NPE();
      if (off < 0 || len < 0 || off + len > a.length) throw SIOOBE(off + len);
      return charsToString(a, off, len);
    },
    'java/lang/String.<init>([B)V': (t, _, a) => { if (a === null) throw NPE(); return decodeBytes(vm, u8(a, 0, a.length), null); },
    'java/lang/String.<init>([BII)V': (t, _, a, off, len) => {
      if (a === null) throw NPE();
      if (off < 0 || len < 0 || off + len > a.length) throw SIOOBE(off + len);
      return decodeBytes(vm, u8(a, off, len), null);
    },
    'java/lang/String.<init>([BLjava/lang/String;)V': (t, _, a, enc) => { if (a === null || enc === null) throw NPE(); return decodeBytes(vm, u8(a, 0, a.length), enc); },
    'java/lang/String.<init>([BIILjava/lang/String;)V': (t, _, a, off, len, enc) => {
      if (a === null || enc === null) throw NPE();
      if (off < 0 || len < 0 || off + len > a.length) throw SIOOBE(off + len);
      return decodeBytes(vm, u8(a, off, len), enc);
    },
    'java/lang/String.<init>(Ljava/lang/StringBuffer;)V': (t, _, sb) => sbOf(sb),
    'java/lang/String.<init>(Ljava/lang/StringBuilder;)V': (t, _, sb) => sbOf(sb),
    'java/lang/String.length()I': (t, s) => s.length,
    'java/lang/String.charAt(I)C': (t, s, i) => { if (i < 0 || i >= s.length) throw SIOOBE(i); return s.charCodeAt(i); },
    'java/lang/String.getChars(II[CI)V': (t, s, b, e, dst, db) => {
      if (dst === null) throw NPE();
      if (b < 0 || b > e || e > s.length) throw SIOOBE(b);
      if (db < 0 || db + (e - b) > dst.length) throw AIOOBE(db);
      for (let i = b; i < e; i++) dst[db++] = s.charCodeAt(i);
    },
    'java/lang/String.getBytes()[B': (t, s) => encodeString(vm, s, null),
    'java/lang/String.getBytes(Ljava/lang/String;)[B': (t, s, enc) => encodeString(vm, s, enc),
    'java/lang/String.equals(Ljava/lang/Object;)Z': (t, s, o) => s === o,
    'java/lang/String.equalsIgnoreCase(Ljava/lang/String;)Z': (t, s, o) => o !== null && s.length === o.length && (s === o || s.toUpperCase() === o.toUpperCase() || s.toLowerCase() === o.toLowerCase()),
    'java/lang/String.compareTo(Ljava/lang/String;)I': (t, s, o) => {
      if (o === null) throw NPE();
      const n = Math.min(s.length, o.length);
      for (let i = 0; i < n; i++) { const d = s.charCodeAt(i) - o.charCodeAt(i); if (d !== 0) return d; }
      return s.length - o.length;
    },
    'java/lang/String.regionMatches(ZILjava/lang/String;II)Z': (t, s, ic, to, o, oo, len) => {
      if (o === null) throw NPE();
      if (to < 0 || oo < 0 || to + len > s.length || oo + len > o.length) return false;
      let a = s.substr(to, len), b = o.substr(oo, len);
      if (ic) { a = a.toUpperCase(); b = b.toUpperCase(); }
      return a === b;
    },
    'java/lang/String.startsWith(Ljava/lang/String;I)Z': (t, s, p, off) => { if (p === null) throw NPE(); return off >= 0 && s.startsWith(p, off); },
    'java/lang/String.endsWith(Ljava/lang/String;)Z': (t, s, p) => { if (p === null) throw NPE(); return s.endsWith(p); },
    'java/lang/String.hashCode()I': (t, s) => javaHash(s),
    'java/lang/String.indexOf(I)I': (t, s, c) => s.indexOf(String.fromCharCode(c)),
    'java/lang/String.indexOf(II)I': (t, s, c, f) => s.indexOf(String.fromCharCode(c), Math.max(0, f)),
    'java/lang/String.lastIndexOf(I)I': (t, s, c) => s.lastIndexOf(String.fromCharCode(c)),
    'java/lang/String.lastIndexOf(II)I': (t, s, c, f) => f < 0 ? -1 : s.lastIndexOf(String.fromCharCode(c), f),
    'java/lang/String.indexOf(Ljava/lang/String;)I': (t, s, p) => { if (p === null) throw NPE(); return s.indexOf(p); },
    'java/lang/String.indexOf(Ljava/lang/String;I)I': (t, s, p, f) => { if (p === null) throw NPE(); return s.indexOf(p, Math.max(0, f)); },
    'java/lang/String.lastIndexOf(Ljava/lang/String;)I': (t, s, p) => { if (p === null) throw NPE(); return s.lastIndexOf(p); },
    'java/lang/String.lastIndexOf(Ljava/lang/String;I)I': (t, s, p, f) => { if (p === null) throw NPE(); return f < 0 ? -1 : s.lastIndexOf(p, f); },
    'java/lang/String.substring(I)Ljava/lang/String;': (t, s, b) => { if (b < 0 || b > s.length) throw SIOOBE(b); return s.substring(b); },
    'java/lang/String.substring(II)Ljava/lang/String;': (t, s, b, e) => { if (b < 0 || e > s.length || b > e) throw SIOOBE(b < 0 ? b : e); return s.substring(b, e); },
    'java/lang/String.concat(Ljava/lang/String;)Ljava/lang/String;': (t, s, o) => { if (o === null) throw NPE(); return s + o; },
    'java/lang/String.replace(CC)Ljava/lang/String;': (t, s, a, b) => s.split(String.fromCharCode(a)).join(String.fromCharCode(b)),
    'java/lang/String.toLowerCase()Ljava/lang/String;': (t, s) => s.toLowerCase(),
    'java/lang/String.toUpperCase()Ljava/lang/String;': (t, s) => s.toUpperCase(),
    'java/lang/String.trim()Ljava/lang/String;': (t, s) => {
      let b = 0, e = s.length;
      while (b < e && s.charCodeAt(b) <= 32) b++;
      while (e > b && s.charCodeAt(e - 1) <= 32) e--;
      return b === 0 && e === s.length ? s : s.substring(b, e);
    },
    'java/lang/String.toCharArray()[C': (t, s) => charArray(s),
    'java/lang/String.intern()Ljava/lang/String;': (t, s) => vm.intern(s),
    'java/lang/String.isEmpty()Z': (t, s) => s.length === 0,
    'java/lang/String.valueOf(C)Ljava/lang/String;': (t, c) => String.fromCharCode(c),
    'java/lang/String.valueOf(I)Ljava/lang/String;': (t, i) => String(i),
    'java/lang/String.valueOf(J)Ljava/lang/String;': (t, l) => l.toString(),
    'java/lang/String.valueOf(F)Ljava/lang/String;': (t, f) => numToString(f, true),
    'java/lang/String.valueOf(D)Ljava/lang/String;': (t, d) => numToString(d, false),

    // ---------------- Boxes & numbers
    'java/lang/Integer.parseInt(Ljava/lang/String;I)I': (t, s, r) => parseIntJava(vm, s, r, 32),
    'java/lang/Integer.toString(II)Ljava/lang/String;': (t, i, r) => i.toString(r < 2 || r > 36 ? 10 : r),
    'java/lang/Integer.toHexString(I)Ljava/lang/String;': (t, i) => (i >>> 0).toString(16),
    'java/lang/Integer.toOctalString(I)Ljava/lang/String;': (t, i) => (i >>> 0).toString(8),
    'java/lang/Integer.toBinaryString(I)Ljava/lang/String;': (t, i) => (i >>> 0).toString(2),
    'java/lang/Long.parseLong(Ljava/lang/String;I)J': (t, s, r) => parseIntJava(vm, s, r, 64),
    'java/lang/Long.toString(JI)Ljava/lang/String;': (t, l, r) => r === -16 ? BigInt.asUintN(64, l).toString(16) : l.toString(r < 2 || r > 36 ? 10 : r),
    'java/lang/Character.isLowerCase(C)Z': (t, c) => { const s = String.fromCharCode(c); return s !== s.toUpperCase() && s === s.toLowerCase(); },
    'java/lang/Character.isUpperCase(C)Z': (t, c) => { const s = String.fromCharCode(c); return s !== s.toLowerCase() && s === s.toUpperCase(); },
    'java/lang/Character.isDigit(C)Z': (t, c) => /\p{Nd}/u.test(String.fromCharCode(c)),
    'java/lang/Character.isLetter(C)Z': (t, c) => /\p{L}/u.test(String.fromCharCode(c)),
    'java/lang/Character.toLowerCase(C)C': (t, c) => { const s = String.fromCharCode(c).toLowerCase(); return s.length === 1 ? s.charCodeAt(0) : c; },
    'java/lang/Character.toUpperCase(C)C': (t, c) => { const s = String.fromCharCode(c).toUpperCase(); return s.length === 1 ? s.charCodeAt(0) : c; },
    'java/lang/Float.parseFloat(Ljava/lang/String;)F': (t, s) => Math.fround(parseFloatJava(vm, s)),
    'java/lang/Double.parseDouble(Ljava/lang/String;)D': (t, s) => parseFloatJava(vm, s),
    'java/lang/Float.floatToIntBits(F)I': (t, f) => { const dv = new DataView(new ArrayBuffer(4)); dv.setFloat32(0, f); return dv.getInt32(0); },
    'java/lang/Float.intBitsToFloat(I)F': (t, i) => { const dv = new DataView(new ArrayBuffer(4)); dv.setInt32(0, i); return dv.getFloat32(0); },
    'java/lang/Double.doubleToLongBits(D)J': (t, d) => { const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, d); return dv.getBigInt64(0); },
    'java/lang/Double.longBitsToDouble(J)D': (t, l) => { const dv = new DataView(new ArrayBuffer(8)); dv.setBigInt64(0, l); return dv.getFloat64(0); },

    // ---------------- Math
    'java/lang/Math.max(FF)F': (t, a, b) => Math.max(a, b),
    'java/lang/Math.max(DD)D': (t, a, b) => Math.max(a, b),
    'java/lang/Math.min(FF)F': (t, a, b) => Math.min(a, b),
    'java/lang/Math.min(DD)D': (t, a, b) => Math.min(a, b),
    'java/lang/Math.sin(D)D': (t, a) => Math.sin(a),
    'java/lang/Math.cos(D)D': (t, a) => Math.cos(a),
    'java/lang/Math.tan(D)D': (t, a) => Math.tan(a),
    'java/lang/Math.asin(D)D': (t, a) => Math.asin(a),
    'java/lang/Math.acos(D)D': (t, a) => Math.acos(a),
    'java/lang/Math.atan(D)D': (t, a) => Math.atan(a),
    'java/lang/Math.atan2(DD)D': (t, a, b) => Math.atan2(a, b),
    'java/lang/Math.sqrt(D)D': (t, a) => Math.sqrt(a),
    'java/lang/Math.ceil(D)D': (t, a) => Math.ceil(a),
    'java/lang/Math.floor(D)D': (t, a) => Math.floor(a),
    'java/lang/Math.exp(D)D': (t, a) => Math.exp(a),
    'java/lang/Math.log(D)D': (t, a) => Math.log(a),
    'java/lang/Math.pow(DD)D': (t, a, b) => Math.pow(a, b),
    'java/lang/Math.random()D': () => Math.random(),
    'java/lang/Math.round(F)I': (t, a) => { const v = Math.floor(a + 0.5); return v !== v ? 0 : Math.max(-2147483648, Math.min(2147483647, v)) | 0; },
    'java/lang/Math.round(D)J': (t, a) => { const v = Math.floor(a + 0.5); return v !== v ? 0n : v >= 9.2e18 ? 9223372036854775807n : v <= -9.2e18 ? -9223372036854775808n : BigInt(v); },

    // ---------------- System / Runtime
    'java/lang/System.currentTimeMillis()J': () => BigInt(Date.now()),
    'java/lang/System.nanoTime()J': () => BigInt(Math.round(performance.now() * 1e6)),
    'java/lang/System.arraycopy(Ljava/lang/Object;ILjava/lang/Object;II)V': (t, src, sp, dst, dp, len) => {
      if (src === null || dst === null) throw NPE();
      if (!src.cls || !src.cls.isArray || !dst.cls || !dst.cls.isArray) throw vm.throwNew('java/lang/ArrayStoreException');
      if (sp < 0 || dp < 0 || len < 0 || sp + len > src.length || dp + len > dst.length) throw AIOOBE(sp + len);
      if (len === 0) return;
      if (ArrayBuffer.isView(src)) {
        if (src.constructor !== dst.constructor) throw vm.throwNew('java/lang/ArrayStoreException');
        dst.set(src.subarray(sp, sp + len), dp);
      } else {
        if (ArrayBuffer.isView(dst)) throw vm.throwNew('java/lang/ArrayStoreException');
        if (src === dst && sp < dp) for (let i = len - 1; i >= 0; i--) dst[dp + i] = src[sp + i];
        else for (let i = 0; i < len; i++) dst[dp + i] = src[sp + i];
      }
    },
    'java/lang/System.identityHashCode(Ljava/lang/Object;)I': (t, o) => o === null ? 0 : typeof o === 'string' ? javaHash(o) : vm.hashCode(o),
    'java/lang/System.getProperty(Ljava/lang/String;)Ljava/lang/String;': (t, k) => {
      if (k === null) throw NPE();
      const v = env.properties[k];
      return v === undefined ? null : v;
    },
    'java/lang/Runtime.exit(I)V': (t) => { env.exit(); t.state = 'waiting'; },

    // ---------------- Thread
    'java/lang/Thread.start()V': (t, self) => {
      if (self.$thread) throw vm.throwNew('java/lang/IllegalThreadStateException');
      const nt = vm.newThread(self.f[vm.fieldSlot('java/lang/Thread', 'name')] || 'Thread');
      nt.jthread = self;
      self.$thread = nt;
      const entry = vm.findVirtual(self.cls, 'entry()V');
      vm.startThread(nt, entry, [self]);
    },
    'java/lang/Thread.currentThread()Ljava/lang/Thread;': (t) => {
      if (!t.jthread) {
        const o = new JObject(vm.threadClass);
        o.f[vm.fieldSlot('java/lang/Thread', 'name')] = t.name;
        o.f[vm.fieldSlot('java/lang/Thread', 'priority')] = 5;
        o.$thread = t;
        t.jthread = o;
      }
      return t.jthread;
    },
    'java/lang/Thread.sleep(J)V': (t, ms) => {
      const n = Number(ms);
      if (n < 0) throw vm.throwNew('java/lang/IllegalArgumentException', 'timeout value is negative');
      if (n === 0) { t.yielded = true; return; }
      return new Async(new Promise(res => { t.sleepTimer = vm.setTimer(() => { t.sleepTimer = null; res(); }, n); t.sleepResolve = res; }));
    },
    'java/lang/Thread.yield()V': (t) => { t.yielded = true; },
    'java/lang/Thread.isAlive()Z': (t, self) => !!(self.$thread && self.$thread.state !== 'dead'),
    'java/lang/Thread.join()V': (t, self) => {
      const th = self.$thread;
      if (!th || th.state === 'dead') return;
      return new Async(new Promise(res => th.joiners.push(res)));
    },
    'java/lang/Thread.activeCount()I': () => vm.threads.size,
    'java/lang/Thread.interrupt0()V': (t, self) => {
      const th = self.$thread;
      if (th && th.sleepTimer) {
        vm.clearTimer(th.sleepTimer);
        th.sleepTimer = null;
        th.pendingException = vm.makeThrowable('java/lang/InterruptedException', null);
        const r = th.sleepResolve; th.sleepResolve = null;
        if (r) r();
      }
    },

    // ---------------- Throwable
    'java/lang/Throwable.fillInStackTrace()Ljava/lang/Throwable;': (t, self) => {
      const tr = vm.captureTrace(t);
      let i = 0;
      while (i < tr.length && /\.(<init>|fillInStackTrace) /.test(tr[i])) i++;
      self.$trace = tr.slice(i);
      return self;
    },
    'java/lang/Throwable.printStackTrace()V': (t, self) => {
      const tr = self.$trace || [];
      env.log(vm.throwableToString(self) + (tr.length ? '\n    at ' + tr.join('\n    at ') : ''), true);
    },

    // ---------------- PrintStream
    'java/io/PrintStream.print0(Ljava/lang/String;Z)V': (t, self, s, err) => {
      const k = err ? 1 : 0;
      outBuf[k] += s;
      let i;
      while ((i = outBuf[k].indexOf('\n')) >= 0) {
        env.log(outBuf[k].slice(0, i), !!err);
        outBuf[k] = outBuf[k].slice(i + 1);
      }
    },

    // ---------------- Data streams
    'java/io/DataInputStream.decodeUTF([B)Ljava/lang/String;': (t, b) => decodeModifiedUTF8(vm, b),
    'java/io/DataOutputStream.encodeUTF(Ljava/lang/String;)[B': (t, s) => vm.wrapArray('B', Int8Array.from(encodeModifiedUTF8(s))),

    // ---------------- util
    'java/util/Date.toString()Ljava/lang/String;': (t, self) => {
      if (dateTimeSlot < 0) dateTimeSlot = vm.fieldSlot('java/util/Date', 'time');
      return new Date(Number(self.f[dateTimeSlot])).toString();
    },
    'java/util/TimeZone.defaultOffset()I': () => -new Date().getTimezoneOffset() * 60000,
    'java/util/Calendar.fields0(JI[I)V': (t, time, off, f) => {
      const d = new Date(Number(time) + off);
      const y = d.getUTCFullYear(), h = d.getUTCHours();
      f[0] = 1; f[1] = y; f[2] = d.getUTCMonth(); f[5] = d.getUTCDate();
      f[6] = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) / 86400000) + 1;
      f[7] = d.getUTCDay() + 1; f[8] = Math.floor((d.getUTCDate() - 1) / 7) + 1;
      f[9] = h >= 12 ? 1 : 0; f[10] = h % 12; f[11] = h; f[12] = d.getUTCMinutes(); f[13] = d.getUTCSeconds();
      f[14] = d.getUTCMilliseconds(); f[15] = off; f[16] = 0;
      f[3] = Math.floor((f[6] - 1) / 7) + 1; f[4] = f[8];
    },
    'java/util/Calendar.time0([II)J': (t, f, off) => BigInt(Date.UTC(f[1], f[2], f[5], f[11], f[12], f[13], f[14]) - off),
  };

  // StringBuffer / StringBuilder (string kept in a JS property)
  for (const C of ['java/lang/StringBuffer', 'java/lang/StringBuilder']) {
    const D = 'L' + C + ';';
    Object.assign(n, {
      [C + '.<init>()V']: (t, o) => { o.$s = ''; },
      [C + '.<init>(Ljava/lang/String;)V']: (t, o, s) => { if (s === null) throw NPE(); o.$s = s; },
      [C + '.length()I']: (t, o) => o.$s.length,
      [C + '.setLength(I)V']: (t, o, len) => {
        if (len < 0) throw SIOOBE(len);
        const s = o.$s;
        o.$s = len <= s.length ? s.slice(0, len) : s + '\0'.repeat(len - s.length);
      },
      [C + '.charAt(I)C']: (t, o, i) => { if (i < 0 || i >= o.$s.length) throw SIOOBE(i); return o.$s.charCodeAt(i); },
      [C + '.setCharAt(IC)V']: (t, o, i, c) => {
        const s = o.$s;
        if (i < 0 || i >= s.length) throw SIOOBE(i);
        o.$s = s.slice(0, i) + String.fromCharCode(c) + s.slice(i + 1);
      },
      [C + '.getChars(II[CI)V']: (t, o, b, e, dst, db) => {
        const s = o.$s;
        if (b < 0 || b > e || e > s.length) throw SIOOBE(b);
        if (db < 0 || db + (e - b) > dst.length) throw AIOOBE(db);
        for (let i = b; i < e; i++) dst[db++] = s.charCodeAt(i);
      },
      [C + '.append(Ljava/lang/String;)' + D]: (t, o, s) => { o.$s += s === null ? 'null' : s; return o; },
      [C + '.append(C)' + D]: (t, o, c) => { o.$s += String.fromCharCode(c); return o; },
      [C + '.append(I)' + D]: (t, o, i) => { o.$s += i; return o; },
      [C + '.insert(ILjava/lang/String;)' + D]: (t, o, off, s) => {
        if (off < 0 || off > o.$s.length) throw SIOOBE(off);
        o.$s = o.$s.slice(0, off) + (s === null ? 'null' : s) + o.$s.slice(off);
        return o;
      },
      [C + '.delete(II)' + D]: (t, o, b, e) => {
        const s = o.$s;
        if (e > s.length) e = s.length;
        if (b < 0 || b > e) throw SIOOBE(b);
        o.$s = s.slice(0, b) + s.slice(e);
        return o;
      },
      [C + '.replace(IILjava/lang/String;)' + D]: (t, o, b, e, str) => {
        const s = o.$s;
        if (e > s.length) e = s.length;
        if (b < 0 || b > e) throw SIOOBE(b);
        o.$s = s.slice(0, b) + str + s.slice(e);
        return o;
      },
      [C + '.reverse()' + D]: (t, o) => { o.$s = o.$s.split('').reverse().join(''); return o; },
      [C + '.indexOf(Ljava/lang/String;)I']: (t, o, s) => o.$s.indexOf(s),
      [C + '.toString()Ljava/lang/String;']: (t, o) => o.$s,
    });
  }
  return n;
}
