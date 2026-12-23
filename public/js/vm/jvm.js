// A small Java virtual machine for J2ME (CLDC 1.1 / MIDP 2.0) games.
// Bytecode interpreter with green threads, written for the browser.
//
// Value representation:
//   int/short/byte/char/boolean/float/double -> JS number
//   long -> BigInt (always kept in signed 64-bit range)
//   java.lang.String -> JS string primitive
//   objects -> JObject { cls, f: [...fields] }
//   arrays -> typed arrays / JS arrays with a `cls` property
// Long and double values take two slots on the operand stack and in locals
// (the value followed by an unused padding slot), exactly like the JVM spec.

import { parseClass, ACC } from './classfile.js';

export class JavaThrow {
  constructor(obj) { this.obj = obj; }
}
export class Async {
  constructor(promise) { this.promise = promise; }
}
export class CallJava {
  // Ask the interpreter to run a Java method on behalf of a native method.
  // `args` are local variable slots (receiver first for instance methods).
  // The value returned by `after(result)` becomes the native method's result.
  constructor(method, args, after, initClass) { this.method = method; this.args = args; this.after = after || (v => v); this.initClass = initClass || null; }
}

export class JObject {
  constructor(cls) { this.cls = cls; this.f = cls.template.slice(); }
}

const MAX_DEPTH = 3000;
const L64 = v => BigInt.asIntN(64, v);

function defaultValue(desc) {
  switch (desc[0]) {
    case 'J': return 0n;
    case 'L': case '[': return null;
    default: return 0;
  }
}

export function parseDescriptor(desc) {
  const params = [];
  let i = 1;
  while (desc[i] !== ')') {
    const start = i;
    while (desc[i] === '[') i++;
    if (desc[i] === 'L') i = desc.indexOf(';', i);
    i++;
    params.push(desc.slice(start, i));
  }
  return { params, ret: desc.slice(i + 1) };
}

function toInt(v) {
  if (v !== v) return 0;
  if (v >= 2147483647) return 2147483647;
  if (v <= -2147483648) return -2147483648;
  return Math.trunc(v) | 0;
}
function toLong(v) {
  if (v !== v) return 0n;
  if (v >= 9223372036854775807) return 9223372036854775807n;
  if (v <= -9223372036854775808) return -9223372036854775808n;
  return BigInt(Math.trunc(v));
}

export class JClass {
  constructor(vm, name) {
    this.vm = vm;
    this.name = name;
    this.super = null;
    this.interfaces = [];
    this.methods = new Map();
    this.vcache = new Map();
    this.fieldMap = new Map();
    this.template = [];
    this.sv = [];
    this.state = 0; // 0 loaded, 2 initialized
    this.isArray = false;
    this.isInterface = false;
    this.access = 0;
    this.assignCache = new Map();
    this.jclass = null;
    this.cp = null;
    this.rcp = null;
    this.elemDesc = null;
  }
  get javaName() { return this.name.replace(/\//g, '.'); }
}

export class Method {
  constructor(cls, m) {
    this.cls = cls;
    this.name = m.name;
    this.desc = m.desc;
    this.key = m.name + m.desc;
    this.access = m.access;
    this.isStatic = !!(m.access & ACC.STATIC);
    this.isNative = !!(m.access & ACC.NATIVE);
    this.isAbstract = !!(m.access & ACC.ABSTRACT);
    this.isSync = !!(m.access & ACC.SYNCHRONIZED);
    const d = parseDescriptor(m.desc);
    this.params = d.params;
    this.ret = d.ret;
    this.retKind = d.ret === 'V' ? 0 : (d.ret === 'J' || d.ret === 'D') ? 2 : 1;
    this.retBool = d.ret === 'Z';
    this.retLong = d.ret === 'J';
    // argument slots excluding the receiver, and slot offsets of each argument (receiver included)
    let slots = 0;
    const map = [];
    if (!this.isStatic) map.push(0);
    const base = this.isStatic ? 0 : 1;
    for (const p of d.params) { map.push(base + slots); slots += (p === 'J' || p === 'D') ? 2 : 1; }
    this.argSlots = slots;
    this.argMap = map;
    this.code = m.code ? m.code.code : null;
    this.maxLocals = m.code ? m.code.maxLocals : 0;
    this.maxStack = m.code ? m.code.maxStack : 0;
    this.handlers = m.code ? m.code.handlers : [];
    this.fn = null;
    this.isStringInit = false;
  }
  toString() { return this.cls.javaName + '.' + this.name; }
}

class Frame {
  constructor(m) {
    this.m = m;
    this.cls = m.cls;
    this.code = m.code;
    this.locals = new Array(m.maxLocals);
    this.stack = new Array(m.maxStack + 2);
    this.sp = 0;
    this.pc = 0;
    this.monitor = null;
    this.after = null;
    this.afterKind = 0;
  }
}

class Monitor {
  constructor() { this.owner = null; this.count = 0; this.entry = []; this.waitSet = []; }
}

let threadIds = 0;
export class JThread {
  constructor(vm, name) {
    this.vm = vm;
    this.id = ++threadIds;
    this.name = name;
    this.frames = [];
    this.state = 'new';
    this.jthread = null;
    this.pendingException = null;
    this.reacquire = null;
    this.timer = null;
    this.yielded = false;
    this.queued = false;
    this.joiners = [];
    this.interrupted = false;
  }
}

class StrInit { }

export class JVM {
  constructor(opts) {
    this.classes = new Map();
    this.missing = new Set(); // classes the game asked for that do not exist here
    this.natives = new Map();
    this.jsClasses = new Map(); // see defineClasses()
    this.findClassBytes = opts.findClassBytes; // name -> Uint8Array|null
    this.log = opts.log || ((s, err) => (err ? console.error : console.log)(s));
    this.onThreadDeath = opts.onThreadDeath || (() => {});
    this.threads = new Set();
    this.queue = [];
    this.current = null;
    this.tickPending = false;
    this.paused = false;
    this.stopped = false;
    this.nextHash = 0x1000;
    this.stringMonitors = new Map();
    this.strings = new Map();
    this.timers = new Set();
    this.stats = { instructions: 0 };
    if (typeof MessageChannel !== 'undefined') {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => this.tick();
      this.postTick = () => ch.port2.postMessage(0);
    } else {
      this.postTick = () => setTimeout(() => this.tick(), 0);
    }
  }

  registerNatives(obj) { for (const k of Object.keys(obj)) this.natives.set(k, obj[k]); }

  init() {
    this.objectClass = this.loadClass('java/lang/Object');
    this.stringClass = this.loadClass('java/lang/String');
    this.classClass = this.loadClass('java/lang/Class');
    this.throwableClass = this.loadClass('java/lang/Throwable');
    this.threadClass = this.loadClass('java/lang/Thread');
    this.msgSlot = this.throwableClass.fieldMap.get('message:Ljava/lang/String;').slot;
  }

  // ---------------------------------------------------------------- classes
  loadClass(name) {
    let c = this.classes.get(name);
    if (c) return c;
    if (name[0] === '[') return this.arrayClass(name);
    const def = this.jsClasses.get(name);
    if (def) return this.createClass(name, def);
    const bytes = this.findClassBytes(name);
    if (!bytes) { this.missing.add(name); throw this.throwNew('java/lang/NoClassDefFoundError', name.replace(/\//g, '.')); }
    const cf = parseClass(bytes);
    if (cf.name !== name) throw this.throwNew('java/lang/NoClassDefFoundError', name + ' (wrong name: ' + cf.name + ')');
    c = new JClass(this, name);
    this.classes.set(name, c);
    try {
      c.access = cf.access;
      c.isInterface = !!(cf.access & ACC.INTERFACE);
      if (cf.superName) c.super = this.loadClass(cf.superName);
      c.interfaces = cf.interfaces.map(n => this.loadInterface(n));
    } catch (e) {
      this.classes.delete(name);
      throw e;
    }
    c.cp = cf.cp;
    c.rcp = new Array(cf.cp.length);
    c.template = c.super ? c.super.template.slice() : [];
    for (const f of cf.fields) {
      const wide = f.desc === 'J' || f.desc === 'D';
      const key = f.name + ':' + f.desc;
      if (f.access & ACC.STATIC) {
        let v = f.constant !== undefined ? f.constant : defaultValue(f.desc);
        if (f.desc === 'J' && typeof v === 'number') v = BigInt(v);
        c.fieldMap.set(key, { cls: c, slot: c.sv.length, isStatic: true, wide, name: f.name });
        c.sv.push(v);
      } else {
        c.fieldMap.set(key, { cls: c, slot: c.template.length, isStatic: false, wide, name: f.name });
        c.template.push(defaultValue(f.desc));
      }
    }
    for (const mi of cf.methods) {
      const m = new Method(c, mi);
      const fn = this.natives.get(name + '.' + m.key);
      if (fn) m.fn = fn;
      else if (m.isNative) {
        const key = name + '.' + m.key;
        m.fn = () => { throw this.throwNew('java/lang/UnsatisfiedLinkError', key); };
      }
      if (c === this.stringClass && m.name === '<init>') m.isStringInit = true;
      c.methods.set(m.key, m);
    }
    if (name === 'java/lang/String') for (const m of c.methods.values()) if (m.name === '<init>') m.isStringInit = true;
    return c;
  }

  // Java classes written in JS, without a .class file. defs: class name -> { super, interface, abstract,
  // interfaces, methods: { '[static ]name(desc)ret': fn(thread, self, ...args) } }. Created when first used.
  defineClasses(defs) { for (const k of Object.keys(defs)) this.jsClasses.set(k, defs[k]); }

  createClass(name, def) {
    const c = new JClass(this, name);
    c.isInterface = !!def.interface;
    c.access = ACC.PUBLIC | (def.interface ? ACC.INTERFACE | ACC.ABSTRACT : def.abstract ? ACC.ABSTRACT : 0);
    c.super = this.loadClass(def.super || 'java/lang/Object');
    c.interfaces = (def.interfaces || []).map(n => this.loadInterface(n));
    c.cp = []; c.rcp = [];
    c.template = c.super.template.slice();
    for (const k of Object.keys(def.methods || {})) {
      const isStatic = k.startsWith('static '), sig = isStatic ? k.slice(7) : k, p = sig.indexOf('(');
      const m = new Method(c, { name: sig.slice(0, p), desc: sig.slice(p), access: ACC.PUBLIC | (isStatic ? ACC.STATIC : 0) });
      m.fn = def.methods[k];
      c.methods.set(m.key, m);
    }
    c.state = c.super.state === 2 ? 2 : 0;
    this.classes.set(name, c);
    return c;
  }

  // Result of a native method that hands over to a Java method.
  callLater(method, args, initClass) { return new CallJava(method, args, null, initClass); }

  // An optional phone API (SMS listener, vendor add-ons...) may be missing: the game's class still loads
  // with an empty interface in its place, since nothing in the emulator ever calls it.
  loadInterface(name) {
    try { return this.loadClass(name); } catch (e) {
      if (this.findClassBytes(name)) throw e;
      const c = new JClass(this, name);
      c.access = ACC.INTERFACE | ACC.ABSTRACT;
      c.isInterface = true;
      c.super = this.objectClass;
      c.state = 2;
      this.classes.set(name, c);
      return c;
    }
  }

  arrayClass(name) {
    let c = this.classes.get(name);
    if (c) return c;
    c = new JClass(this, name);
    c.isArray = true;
    c.super = this.objectClass || this.loadClass('java/lang/Object');
    c.elemDesc = name.slice(1);
    c.state = 2;
    this.classes.set(name, c);
    return c;
  }

  componentClass(arrCls) {
    const d = arrCls.elemDesc;
    if (d[0] === 'L') return this.loadClass(d.slice(1, -1));
    if (d[0] === '[') return this.arrayClass(d);
    return null; // primitive
  }

  classOf(o) { return typeof o === 'string' ? this.stringClass : o.cls; }

  classObject(c) {
    if (!c.jclass) {
      const o = new JObject(this.classClass);
      o.$cls = c;
      c.jclass = o;
    }
    return c.jclass;
  }

  isAssignable(from, to) {
    if (from === to) return true;
    const cached = from.assignCache.get(to);
    if (cached !== undefined) return cached;
    let r = false;
    if (from.isArray) {
      if (!to.isArray) r = to === this.objectClass || to.name === 'java/lang/Cloneable';
      else {
        const a = from.elemDesc, b = to.elemDesc;
        if (a[0] === 'L' || a[0] === '[') r = (b[0] === 'L' || b[0] === '[') && this.isAssignable(this.componentClass(from), this.componentClass(to));
        else r = a === b;
      }
    } else if (to.isInterface) {
      r = this.implementsInterface(from, to);
    } else {
      for (let c = from.super; c; c = c.super) if (c === to) { r = true; break; }
    }
    from.assignCache.set(to, r);
    return r;
  }

  implementsInterface(c, i) {
    for (let k = c; k; k = k.super) {
      for (const x of k.interfaces) if (x === i || this.implementsInterface(x, i)) return true;
    }
    return false;
  }

  instanceOf(o, c) { return this.isAssignable(this.classOf(o), c); }

  findMethod(cls, key) {
    for (let c = cls; c; c = c.super) {
      const m = c.methods.get(key);
      if (m) return m;
    }
    const stack = [cls];
    while (stack.length) {
      const c = stack.pop();
      for (const i of c.interfaces) {
        const m = i.methods.get(key);
        if (m) return m;
        stack.push(i);
      }
      if (c.super) stack.push(c.super);
    }
    return null;
  }

  findVirtual(cls, key) {
    let m = cls.vcache.get(key);
    if (m === undefined) {
      m = null;
      for (let c = cls; c; c = c.super) {
        const x = c.methods.get(key);
        if (x && !x.isAbstract) { m = x; break; }
      }
      if (!m) m = this.findMethod(cls, key);
      cls.vcache.set(key, m);
    }
    return m;
  }

  findField(cls, key) {
    for (let c = cls; c; c = c.super) {
      const f = c.fieldMap.get(key);
      if (f) return f;
      for (const i of c.interfaces) { const g = this.findField(i, key); if (g) return g; }
    }
    return null;
  }

  // false when a method can have no effect at all: it stores nothing and calls only methods like itself.
  // (Publishers often disabled a feature by leaving such a method behind instead of deleting it.)
  hasEffect(m, depth = 0) {
    if (m.fn || !m.code) return true;
    if (m.effect !== undefined) return m.effect;
    if (depth > 4) return true;
    const c = m.code;
    const s4 = p => (c[p] << 24) | (c[p + 1] << 16) | (c[p + 2] << 8) | c[p + 3];
    let r = false;
    for (let pc = 0; pc < c.length && !r;) {
      const op = c[pc];
      if (op === 179 || op === 181 || (op >= 79 && op <= 86) || op === 191 || op === 186) r = true; // putstatic, putfield, array stores, athrow
      else if (op >= 182 && op <= 185) {
        const ref = this.cpMember(m.cls, (c[pc + 1] << 8) | c[pc + 2]);
        let t = null;
        try { if (ref.className[0] !== '[') t = this.findVirtual(this.loadClass(ref.className), ref.name + ref.desc); } catch (e) { /* missing class */ }
        r = !t || t.isAbstract || (t !== m && this.hasEffect(t, depth + 1));
      }
      if (op === 170) { const p = (pc + 4) & ~3; pc = p + 12 + (s4(p + 8) - s4(p + 4) + 1) * 4; }
      else if (op === 171) { const p = (pc + 4) & ~3; pc = p + 8 + s4(p + 4) * 8; }
      else if (op === 196) pc += c[pc + 1] === 132 ? 6 : 4;
      else pc += op === 185 || op === 186 || op === 200 || op === 201 ? 5 : op === 197 ? 4
        : op === 17 || op === 19 || op === 20 || op === 132 || (op >= 153 && op <= 168) || (op >= 178 && op <= 184) || op === 187 || op === 189 || op === 192 || op === 193 || op === 198 || op === 199 ? 3
          : op === 16 || op === 18 || (op >= 21 && op <= 25) || (op >= 54 && op <= 58) || op === 169 || op === 188 ? 2 : 1;
    }
    if (depth === 0 || r) m.effect = r;
    return r;
  }

  // Slot of an instance field by name (for natives)
  fieldSlot(className, name) {
    const c = this.loadClass(className);
    for (let k = c; k; k = k.super) for (const f of k.fieldMap.values()) if (!f.isStatic && f.name === name) return f.slot;
    throw new Error('No field ' + className + '.' + name);
  }
  staticRef(className, name) {
    const c = this.loadClass(className);
    for (const f of c.fieldMap.values()) if (f.isStatic && f.name === name) return f;
    throw new Error('No static field ' + className + '.' + name);
  }

  // ---------------------------------------------------------- constant pool
  cpClass(cls, idx) {
    let r = cls.rcp[idx];
    if (r === undefined) {
      r = this.loadClass(cls.cp[cls.cp[idx].nameIndex].value);
      cls.rcp[idx] = r;
    }
    return r;
  }

  cpMember(cls, idx) {
    const e = cls.cp[idx];
    const ce = cls.cp[e.classIndex];
    const nt = cls.cp[e.ntIndex];
    return {
      className: cls.cp[ce.nameIndex].value,
      name: cls.cp[nt.nameIndex].value,
      desc: cls.cp[nt.descIndex].value,
    };
  }

  methodRef(cls, idx) {
    let r = cls.rcp[idx];
    if (r === undefined) {
      const m = this.cpMember(cls, idx);
      const target = m.className[0] === '[' ? this.objectClass : this.loadClass(m.className);
      const d = parseDescriptor(m.desc);
      let slots = 0;
      for (const p of d.params) slots += (p === 'J' || p === 'D') ? 2 : 1;
      r = { cls: target, name: m.name, desc: m.desc, key: m.name + m.desc, argSlots: slots, resolved: null };
      cls.rcp[idx] = r;
    }
    return r;
  }

  fieldRef(cls, idx) {
    let r = cls.rcp[idx];
    if (r === undefined) {
      const m = this.cpMember(cls, idx);
      const c = this.loadClass(m.className);
      r = this.findField(c, m.name + ':' + m.desc);
      if (!r) throw this.throwNew('java/lang/NoSuchFieldError', m.className.replace(/\//g, '.') + '.' + m.name);
      cls.rcp[idx] = r;
    }
    return r;
  }

  cpConstant(cls, idx) {
    let r = cls.rcp[idx];
    if (r === undefined) {
      const e = cls.cp[idx];
      switch (e.tag) {
        case 3: case 4: case 5: case 6: r = e.value; break;
        case 8: r = this.intern(cls.cp[e.stringIndex].value); break;
        case 7: r = this.classObject(this.cpClass(cls, idx)); break;
        default: throw new Error('Bad ldc constant tag ' + e.tag);
      }
      cls.rcp[idx] = r;
    }
    return r;
  }

  intern(s) {
    const x = this.strings.get(s);
    if (x !== undefined) return x;
    this.strings.set(s, s);
    return s;
  }

  // -------------------------------------------------------------- objects
  newObject(cls) { return new JObject(cls); }

  newArray(elemDesc, n) {
    if (n < 0) throw this.throwNew('java/lang/NegativeArraySizeException', String(n));
    let a;
    switch (elemDesc[0]) {
      case 'Z': case 'B': a = new Int8Array(n); break;
      case 'C': a = new Uint16Array(n); break;
      case 'S': a = new Int16Array(n); break;
      case 'I': a = new Int32Array(n); break;
      case 'J': a = new BigInt64Array(n); break;
      case 'F': a = new Float32Array(n); break;
      case 'D': a = new Float64Array(n); break;
      default: a = new Array(n).fill(null);
    }
    a.cls = this.arrayClass('[' + elemDesc);
    return a;
  }

  wrapArray(elemDesc, a) { a.cls = this.arrayClass('[' + elemDesc); return a; }

  multiArray(desc, dims, d) {
    const n = dims[d];
    const elem = desc.slice(1);
    const a = this.newArray(elem, n);
    if (d + 1 < dims.length) for (let i = 0; i < n; i++) a[i] = this.multiArray(elem, dims, d + 1);
    return a;
  }

  hashCode(o) {
    if (o.$h === undefined) o.$h = (this.nextHash = (this.nextHash * 1103515245 + 12345) & 0x7fffffff) || 1;
    return o.$h;
  }

  makeThrowable(className, msg) {
    const c = this.loadClass(className);
    const o = new JObject(c);
    o.f[this.msgSlot] = msg === undefined ? null : msg;
    o.$trace = this.current ? this.captureTrace(this.current) : [];
    return o;
  }

  throwNew(className, msg) { return new JavaThrow(this.makeThrowable(className, msg)); }

  captureTrace(thread) {
    const out = [];
    for (let i = thread.frames.length - 1; i >= 0; i--) {
      const f = thread.frames[i];
      out.push(f.m.cls.javaName + '.' + f.m.name + ' (pc ' + f.pc + ')');
    }
    return out;
  }

  throwableToString(o) {
    const msg = o.f[this.msgSlot];
    return o.cls.javaName + (msg !== null && msg !== undefined ? ': ' + msg : '');
  }

  // ------------------------------------------------------------- monitors
  monitorOf(o) {
    if (typeof o === 'string') {
      let m = this.stringMonitors.get(o);
      if (!m) { m = new Monitor(); this.stringMonitors.set(o, m); }
      return m;
    }
    return o.$mon || (o.$mon = new Monitor());
  }

  monitorEnter(t, o) {
    if (o === null || o === undefined) throw this.throwNew('java/lang/NullPointerException');
    const m = this.monitorOf(o);
    if (m.owner === null) { m.owner = t; m.count = 1; return true; }
    if (m.owner === t) { m.count++; return true; }
    m.entry.push(t);
    t.state = 'blocked';
    return false;
  }

  monitorExit(t, o) {
    const m = this.monitorOf(o);
    if (m.owner !== t) throw this.throwNew('java/lang/IllegalMonitorStateException');
    if (--m.count === 0) this.releaseMonitor(m);
  }

  releaseMonitor(m) {
    m.owner = null;
    m.count = 0;
    const waiting = m.entry;
    m.entry = [];
    for (const w of waiting) this.wake(w);
  }

  wait(t, o, ms) {
    const m = this.monitorOf(o);
    if (m.owner !== t) throw this.throwNew('java/lang/IllegalMonitorStateException');
    t.reacquire = { m, count: m.count };
    this.releaseMonitor(m);
    m.waitSet.push(t);
    t.state = 'waiting';
    if (ms > 0) {
      t.timer = this.setTimer(() => {
        t.timer = null;
        const i = m.waitSet.indexOf(t);
        if (i >= 0) { m.waitSet.splice(i, 1); this.wake(t); }
      }, ms);
    }
  }

  notify(t, o, all) {
    const m = this.monitorOf(o);
    if (m.owner !== t) throw this.throwNew('java/lang/IllegalMonitorStateException');
    const list = all ? m.waitSet.splice(0) : m.waitSet.splice(0, 1);
    for (const w of list) {
      if (w.timer) { this.clearTimer(w.timer); w.timer = null; }
      this.wake(w);
    }
  }

  setTimer(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); if (!this.stopped) fn(); }, ms);
    this.timers.add(id);
    return id;
  }
  clearTimer(id) { clearTimeout(id); this.timers.delete(id); }

  // ------------------------------------------------------------- threads
  newThread(name) {
    const t = new JThread(this, name);
    this.threads.add(t);
    return t;
  }

  // Start a thread that runs method `m` with the given local slots.
  startThread(t, m, args, initClass) {
    const f = new Frame(m);
    for (let i = 0; i < args.length; i++) f.locals[i] = args[i];
    t.frames.push(f);
    if (initClass) this.initClass(t, initClass);
    this.wake(t);
  }

  wake(t) {
    if (t.state === 'dead') return;
    t.state = 'runnable';
    if (!t.queued) { t.queued = true; this.queue.push(t); }
    this.requestTick();
  }

  requestTick() {
    if (!this.tickPending && !this.paused && !this.stopped) { this.tickPending = true; this.postTick(); }
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; if (this.queue.length) this.requestTick(); }
  stop() {
    this.stopped = true;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.queue = [];
  }

  tick() {
    this.tickPending = false;
    if (this.paused || this.stopped) return;
    const end = performance.now() + 10;
    while (this.queue.length && !this.paused && !this.stopped) {
      const t = this.queue.shift();
      t.queued = false;
      if (t.state !== 'runnable') continue;
      if (t.reacquire) {
        const r = t.reacquire;
        if (r.m.owner === null) { r.m.owner = t; r.m.count = r.count; t.reacquire = null; }
        else if (r.m.owner !== t) { r.m.entry.push(t); t.state = 'blocked'; continue; }
        else t.reacquire = null;
      }
      t.state = 'running';
      t.yielded = false;
      this.current = t;
      try {
        this.run(t, 30000);
      } catch (e) {
        this.log('VM internal error in ' + t.name + ': ' + (e && e.stack || e), true);
        this.killThread(t, e);
      }
      this.current = null;
      if (t.state === 'running') {
        if (t.yielded && this.queue.length === 0) {
          // Thread.yield() with nothing else to run: games spin like this while waiting for the next
          // frame. Give the CPU back to the browser for a moment instead of burning it at 100%.
          t.state = 'yieldwait';
          this.setTimer(() => { if (t.state === 'yieldwait') this.wake(t); }, 1);
          continue;
        }
        t.state = 'runnable';
        t.queued = true;
        this.queue.push(t);
      }
      if (performance.now() >= end) break;
    }
    if (this.queue.length) this.requestTick();
  }

  threadDone(t) {
    t.state = 'dead';
    this.threads.delete(t);
    for (const j of t.joiners) j();
    t.joiners = [];
  }

  killThread(t, err) {
    t.frames = [];
    this.threadDone(t);
    this.onThreadDeath(t, err);
  }

  // Push clinit frames for cls and its uninitialized superclasses.
  // Returns true if nothing had to be run.
  initClass(t, cls) {
    if (cls.state === 2) return true;
    const chain = [];
    for (let c = cls; c && c.state !== 2; c = c.super) chain.push(c);
    let pushed = false;
    for (const c of chain) {
      c.state = 2;
      const m = c.methods.get('<clinit>()V');
      if (m) {
        if (t.frames.length > MAX_DEPTH) throw this.throwNew('java/lang/StackOverflowError');
        t.frames.push(new Frame(m));
        pushed = true;
      }
    }
    return !pushed;
  }

  toJavaException(e) {
    if (e instanceof JavaThrow) return e.obj;
    if (e instanceof TypeError) {
      if (this.debug) this.log('NPE from: ' + e.stack, true);
      return this.makeThrowable('java/lang/NullPointerException', null);
    }
    if (e instanceof RangeError && /call stack/i.test(e.message)) return this.makeThrowable('java/lang/StackOverflowError', null);
    this.log('Internal error: ' + (e && e.stack || e), true);
    return this.makeThrowable('java/lang/Error', String(e && e.message || e));
  }

  // Find a handler for exception `ex`. Returns false if the thread died.
  handleException(t, ex, faultingTop) {
    const frames = t.frames;
    let first = faultingTop;
    const exCls = this.classOf(ex);
    while (frames.length) {
      const f = frames[frames.length - 1];
      const at = first ? f.pc : f.pc - 1;
      first = false;
      const hs = f.m.handlers;
      for (let i = 0; i < hs.length; i++) {
        const h = hs[i];
        if (at >= h.start && at < h.end) {
          let ok = h.catchType === 0;
          if (!ok) {
            try { ok = this.isAssignable(exCls, this.cpClass(f.cls, h.catchType)); } catch (e) { ok = false; }
          }
          if (ok) {
            f.pc = h.handler;
            f.sp = 0;
            f.stack[f.sp++] = ex;
            return true;
          }
        }
      }
      if (f.monitor !== null) { try { this.monitorExit(t, f.monitor); } catch (e) { /* ignore */ } }
      frames.pop();
    }
    const trace = ex.$trace ? '\n    at ' + ex.$trace.join('\n    at ') : '';
    this.log('Uncaught exception in thread "' + t.name + '": ' + this.throwableToString(ex) + trace, true);
    this.threadDone(t);
    this.onThreadDeath(t, ex);
    return false;
  }

  // Invoke method m. `slots` = argument slots including the receiver.
  // Returns true if the current thread has to stop running.
  invoke(t, frame, m, slots, opPc) {
    const stack = frame.stack;
    const base = frame.sp - slots;
    if (m.fn !== null) {
      const am = m.argMap, fn = m.fn;
      let r;
      switch (am.length) {
        case 0: frame.sp = base; r = fn(t); break;
        case 1: frame.sp = base; r = fn(t, stack[base + am[0]]); break;
        case 2: frame.sp = base; r = fn(t, stack[base + am[0]], stack[base + am[1]]); break;
        case 3: frame.sp = base; r = fn(t, stack[base + am[0]], stack[base + am[1]], stack[base + am[2]]); break;
        case 4: frame.sp = base; r = fn(t, stack[base + am[0]], stack[base + am[1]], stack[base + am[2]], stack[base + am[3]]); break;
        default: {
          const args = new Array(am.length);
          for (let i = 0; i < am.length; i++) args[i] = stack[base + am[i]];
          frame.sp = base;
          r = fn(t, ...args);
        }
      }
      if (m.isStringInit) {
        // replace the uninitialized placeholder with the real string
        const ph = stack[base];
        for (let i = 0; i < frame.sp; i++) if (stack[i] === ph) stack[i] = r;
        const lc = frame.locals;
        for (let i = 0; i < lc.length; i++) if (lc[i] === ph) lc[i] = r;
        return false;
      }
      if (r instanceof Async) {
        t.state = 'waiting';
        const kind = m.retKind, isBool = m.retBool, isLong = m.retLong;
        r.promise.then(v => {
          if (t.state === 'dead') return;
          if (kind === 1) frame.stack[frame.sp++] = isBool ? (v ? 1 : 0) : v;
          else if (kind === 2) { frame.stack[frame.sp] = (isLong && typeof v === 'number') ? BigInt(v) : v; frame.sp += 2; }
          this.wake(t);
        }, e => {
          if (t.state === 'dead') return;
          t.pendingException = e instanceof JavaThrow ? e.obj : this.makeThrowable('java/lang/Error', String(e && e.message || e));
          this.wake(t);
        });
        return true;
      }
      if (r instanceof CallJava) {
        const tm = r.method;
        const nf = new Frame(tm);
        for (let i = 0; i < r.args.length; i++) nf.locals[i] = r.args[i];
        nf.after = r.after;
        nf.afterKind = m.retKind;
        t.frames.push(nf);
        if (r.initClass) this.initClass(t, r.initClass);
        return false;
      }
      if (m.retKind === 1) stack[frame.sp++] = m.retBool ? (r ? 1 : 0) : r;
      else if (m.retKind === 2) { stack[frame.sp] = (m.retLong && typeof r === 'number') ? BigInt(r) : r; frame.sp += 2; }
      return t.state !== 'running' || t.yielded;
    }
    if (m.isAbstract || m.code === null) throw this.throwNew('java/lang/AbstractMethodError', m.toString());
    if (t.frames.length > MAX_DEPTH) throw this.throwNew('java/lang/StackOverflowError');
    let mon = null;
    if (m.isSync) {
      mon = m.isStatic ? this.classObject(m.cls) : stack[base];
      if (!this.monitorEnter(t, mon)) { frame.pc = opPc; return true; }
    }
    const nf = new Frame(m);
    const lc = nf.locals;
    for (let i = 0; i < slots; i++) lc[i] = stack[base + i];
    frame.sp = base;
    nf.monitor = mon;
    t.frames.push(nf);
    return false;
  }

  doReturn(t, frame, v, kind) {
    if (frame.monitor !== null) this.monitorExit(t, frame.monitor);
    const frames = t.frames;
    frames.pop();
    if (frame.after !== null) { v = frame.after(v); kind = frame.afterKind; }
    if (frames.length === 0) { this.threadDone(t); return true; }
    const c = frames[frames.length - 1];
    if (kind === 1) c.stack[c.sp++] = v;
    else if (kind === 2) { c.stack[c.sp] = v; c.sp += 2; }
    return false;
  }

  // ------------------------------------------------------------ interpreter
  run(t, budget) {
    const frames = t.frames;
    if (t.pendingException) {
      const ex = t.pendingException;
      t.pendingException = null;
      if (!this.handleException(t, ex, false)) return;
    }
    if (frames.length === 0) { this.threadDone(t); return; }
    let frame = frames[frames.length - 1];
    let code = frame.code, stack = frame.stack, locals = frame.locals, pc = frame.pc, sp = frame.sp, cls = frame.cls;
    let opPc = pc;
    const vm = this;
    const startBudget = budget;
    for (;;) {
      try {
        while (budget-- > 0) {
          opPc = pc;
          const op = code[pc];
          switch (op) {
            case 0: pc++; break;
            case 1: stack[sp++] = null; pc++; break;
            case 2: case 3: case 4: case 5: case 6: case 7: case 8: stack[sp++] = op - 3; pc++; break;
            case 9: stack[sp] = 0n; sp += 2; pc++; break;
            case 10: stack[sp] = 1n; sp += 2; pc++; break;
            case 11: stack[sp++] = 0; pc++; break;
            case 12: stack[sp++] = 1; pc++; break;
            case 13: stack[sp++] = 2; pc++; break;
            case 14: stack[sp] = 0; sp += 2; pc++; break;
            case 15: stack[sp] = 1; sp += 2; pc++; break;
            case 16: stack[sp++] = (code[pc + 1] << 24) >> 24; pc += 2; break;
            case 17: stack[sp++] = ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16; pc += 3; break;
            case 18: stack[sp++] = vm.cpConstant(cls, code[pc + 1]); pc += 2; break;
            case 19: stack[sp++] = vm.cpConstant(cls, (code[pc + 1] << 8) | code[pc + 2]); pc += 3; break;
            case 20: stack[sp] = vm.cpConstant(cls, (code[pc + 1] << 8) | code[pc + 2]); sp += 2; pc += 3; break;
            case 21: case 23: case 25: stack[sp++] = locals[code[pc + 1]]; pc += 2; break;
            case 22: case 24: stack[sp] = locals[code[pc + 1]]; sp += 2; pc += 2; break;
            case 26: case 27: case 28: case 29: stack[sp++] = locals[op - 26]; pc++; break;
            case 30: case 31: case 32: case 33: stack[sp] = locals[op - 30]; sp += 2; pc++; break;
            case 34: case 35: case 36: case 37: stack[sp++] = locals[op - 34]; pc++; break;
            case 38: case 39: case 40: case 41: stack[sp] = locals[op - 38]; sp += 2; pc++; break;
            case 42: case 43: case 44: case 45: stack[sp++] = locals[op - 42]; pc++; break;
            case 46: case 48: case 50: case 51: case 52: case 53: { // xaload (1 slot)
              const i = stack[--sp], a = stack[--sp];
              if (i >>> 0 >= a.length) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException', String(i));
              stack[sp++] = a[i]; pc++; break;
            }
            case 47: case 49: { // laload, daload
              const i = stack[--sp], a = stack[--sp];
              if (i >>> 0 >= a.length) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException', String(i));
              stack[sp] = a[i]; sp += 2; pc++; break;
            }
            case 54: case 56: case 58: locals[code[pc + 1]] = stack[--sp]; pc += 2; break;
            case 55: case 57: sp -= 2; locals[code[pc + 1]] = stack[sp]; pc += 2; break;
            case 59: case 60: case 61: case 62: locals[op - 59] = stack[--sp]; pc++; break;
            case 63: case 64: case 65: case 66: sp -= 2; locals[op - 63] = stack[sp]; pc++; break;
            case 67: case 68: case 69: case 70: locals[op - 67] = stack[--sp]; pc++; break;
            case 71: case 72: case 73: case 74: sp -= 2; locals[op - 71] = stack[sp]; pc++; break;
            case 75: case 76: case 77: case 78: locals[op - 75] = stack[--sp]; pc++; break;
            case 79: case 81: case 83: case 84: case 85: case 86: { // xastore (1 slot)
              const v = stack[--sp], i = stack[--sp], a = stack[--sp];
              if (i >>> 0 >= a.length) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException', String(i));
              a[i] = v; pc++; break;
            }
            case 80: case 82: { // lastore, dastore
              sp -= 2;
              const v = stack[sp], i = stack[--sp], a = stack[--sp];
              if (i >>> 0 >= a.length) throw vm.throwNew('java/lang/ArrayIndexOutOfBoundsException', String(i));
              a[i] = v; pc++; break;
            }
            case 87: sp--; pc++; break;
            case 88: sp -= 2; pc++; break;
            case 89: stack[sp] = stack[sp - 1]; sp++; pc++; break;
            case 90: { const v1 = stack[sp - 1], v2 = stack[sp - 2]; stack[sp - 2] = v1; stack[sp - 1] = v2; stack[sp++] = v1; pc++; break; }
            case 91: { const v1 = stack[sp - 1], v2 = stack[sp - 2], v3 = stack[sp - 3]; stack[sp - 3] = v1; stack[sp - 2] = v3; stack[sp - 1] = v2; stack[sp++] = v1; pc++; break; }
            case 92: stack[sp] = stack[sp - 2]; stack[sp + 1] = stack[sp - 1]; sp += 2; pc++; break;
            case 93: { const v1 = stack[sp - 1], v2 = stack[sp - 2], v3 = stack[sp - 3];
              stack[sp - 3] = v2; stack[sp - 2] = v1; stack[sp - 1] = v3; stack[sp] = v2; stack[sp + 1] = v1; sp += 2; pc++; break; }
            case 94: { const v1 = stack[sp - 1], v2 = stack[sp - 2], v3 = stack[sp - 3], v4 = stack[sp - 4];
              stack[sp - 4] = v2; stack[sp - 3] = v1; stack[sp - 2] = v4; stack[sp - 1] = v3; stack[sp] = v2; stack[sp + 1] = v1; sp += 2; pc++; break; }
            case 95: { const v = stack[sp - 1]; stack[sp - 1] = stack[sp - 2]; stack[sp - 2] = v; pc++; break; }
            case 96: sp--; stack[sp - 1] = (stack[sp - 1] + stack[sp]) | 0; pc++; break;
            case 97: sp -= 2; stack[sp - 2] = L64(stack[sp - 2] + stack[sp]); pc++; break;
            case 98: sp--; stack[sp - 1] = Math.fround(stack[sp - 1] + stack[sp]); pc++; break;
            case 99: sp -= 2; stack[sp - 2] = stack[sp - 2] + stack[sp]; pc++; break;
            case 100: sp--; stack[sp - 1] = (stack[sp - 1] - stack[sp]) | 0; pc++; break;
            case 101: sp -= 2; stack[sp - 2] = L64(stack[sp - 2] - stack[sp]); pc++; break;
            case 102: sp--; stack[sp - 1] = Math.fround(stack[sp - 1] - stack[sp]); pc++; break;
            case 103: sp -= 2; stack[sp - 2] = stack[sp - 2] - stack[sp]; pc++; break;
            case 104: sp--; stack[sp - 1] = Math.imul(stack[sp - 1], stack[sp]); pc++; break;
            case 105: sp -= 2; stack[sp - 2] = L64(stack[sp - 2] * stack[sp]); pc++; break;
            case 106: sp--; stack[sp - 1] = Math.fround(stack[sp - 1] * stack[sp]); pc++; break;
            case 107: sp -= 2; stack[sp - 2] = stack[sp - 2] * stack[sp]; pc++; break;
            case 108: { const b = stack[--sp]; if (b === 0) throw vm.throwNew('java/lang/ArithmeticException', '/ by zero');
              stack[sp - 1] = (stack[sp - 1] / b) | 0; pc++; break; }
            case 109: { sp -= 2; const b = stack[sp]; if (b === 0n) throw vm.throwNew('java/lang/ArithmeticException', '/ by zero');
              stack[sp - 2] = L64(stack[sp - 2] / b); pc++; break; }
            case 110: sp--; stack[sp - 1] = Math.fround(stack[sp - 1] / stack[sp]); pc++; break;
            case 111: sp -= 2; stack[sp - 2] = stack[sp - 2] / stack[sp]; pc++; break;
            case 112: { const b = stack[--sp]; if (b === 0) throw vm.throwNew('java/lang/ArithmeticException', '/ by zero');
              stack[sp - 1] = (stack[sp - 1] % b) | 0; pc++; break; }
            case 113: { sp -= 2; const b = stack[sp]; if (b === 0n) throw vm.throwNew('java/lang/ArithmeticException', '/ by zero');
              stack[sp - 2] = stack[sp - 2] % b; pc++; break; }
            case 114: sp--; stack[sp - 1] = Math.fround(stack[sp - 1] % stack[sp]); pc++; break;
            case 115: sp -= 2; stack[sp - 2] = stack[sp - 2] % stack[sp]; pc++; break;
            case 116: stack[sp - 1] = (-stack[sp - 1]) | 0; pc++; break;
            case 117: stack[sp - 2] = L64(-stack[sp - 2]); pc++; break;
            case 118: case 119: stack[sp - (op === 118 ? 1 : 2)] = -stack[sp - (op === 118 ? 1 : 2)]; pc++; break;
            case 120: sp--; stack[sp - 1] = stack[sp - 1] << stack[sp]; pc++; break;
            case 121: sp--; stack[sp - 2] = L64(stack[sp - 2] << BigInt(stack[sp] & 63)); pc++; break;
            case 122: sp--; stack[sp - 1] = stack[sp - 1] >> stack[sp]; pc++; break;
            case 123: sp--; stack[sp - 2] = stack[sp - 2] >> BigInt(stack[sp] & 63); pc++; break;
            case 124: sp--; stack[sp - 1] = (stack[sp - 1] >>> stack[sp]) | 0; pc++; break;
            case 125: sp--; stack[sp - 2] = L64(BigInt.asUintN(64, stack[sp - 2]) >> BigInt(stack[sp] & 63)); pc++; break;
            case 126: sp--; stack[sp - 1] = stack[sp - 1] & stack[sp]; pc++; break;
            case 127: sp -= 2; stack[sp - 2] = stack[sp - 2] & stack[sp]; pc++; break;
            case 128: sp--; stack[sp - 1] = stack[sp - 1] | stack[sp]; pc++; break;
            case 129: sp -= 2; stack[sp - 2] = stack[sp - 2] | stack[sp]; pc++; break;
            case 130: sp--; stack[sp - 1] = stack[sp - 1] ^ stack[sp]; pc++; break;
            case 131: sp -= 2; stack[sp - 2] = stack[sp - 2] ^ stack[sp]; pc++; break;
            case 132: { const i = code[pc + 1]; locals[i] = (locals[i] + ((code[pc + 2] << 24) >> 24)) | 0; pc += 3; break; }
            case 133: stack[sp - 1] = BigInt(stack[sp - 1]); sp++; pc++; break;
            case 134: stack[sp - 1] = Math.fround(stack[sp - 1]); pc++; break;
            case 135: sp++; pc++; break;
            case 136: sp -= 2; stack[sp] = Number(BigInt.asIntN(32, stack[sp])); sp++; pc++; break;
            case 137: sp--; stack[sp - 1] = Math.fround(Number(stack[sp - 1])); pc++; break;
            case 138: stack[sp - 2] = Number(stack[sp - 2]); pc++; break;
            case 139: stack[sp - 1] = toInt(stack[sp - 1]); pc++; break;
            case 140: stack[sp - 1] = toLong(stack[sp - 1]); sp++; pc++; break;
            case 141: sp++; pc++; break;
            case 142: sp--; stack[sp - 1] = toInt(stack[sp - 1]); pc++; break;
            case 143: stack[sp - 2] = toLong(stack[sp - 2]); pc++; break;
            case 144: sp--; stack[sp - 1] = Math.fround(stack[sp - 1]); pc++; break;
            case 145: stack[sp - 1] = (stack[sp - 1] << 24) >> 24; pc++; break;
            case 146: stack[sp - 1] = stack[sp - 1] & 0xffff; pc++; break;
            case 147: stack[sp - 1] = (stack[sp - 1] << 16) >> 16; pc++; break;
            case 148: { sp -= 4; const a = stack[sp], b = stack[sp + 2]; stack[sp++] = a > b ? 1 : a < b ? -1 : 0; pc++; break; }
            case 149: case 150: { const b = stack[--sp], a = stack[--sp];
              stack[sp++] = a > b ? 1 : a < b ? -1 : a === b ? 0 : (op === 149 ? -1 : 1); pc++; break; }
            case 151: case 152: { sp -= 4; const a = stack[sp], b = stack[sp + 2];
              stack[sp++] = a > b ? 1 : a < b ? -1 : a === b ? 0 : (op === 151 ? -1 : 1); pc++; break; }
            case 153: pc += stack[--sp] === 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 154: pc += stack[--sp] !== 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 155: pc += stack[--sp] < 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 156: pc += stack[--sp] >= 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 157: pc += stack[--sp] > 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 158: pc += stack[--sp] <= 0 ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 159: sp -= 2; pc += stack[sp] === stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 160: sp -= 2; pc += stack[sp] !== stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 161: sp -= 2; pc += stack[sp] < stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 162: sp -= 2; pc += stack[sp] >= stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 163: sp -= 2; pc += stack[sp] > stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 164: sp -= 2; pc += stack[sp] <= stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 165: sp -= 2; pc += stack[sp] === stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 166: sp -= 2; pc += stack[sp] !== stack[sp + 1] ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 167: pc += ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16; break;
            case 168: stack[sp++] = pc + 3; pc += ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16; break;
            case 169: pc = locals[code[pc + 1]]; break;
            case 170: {
              let p = (pc + 4) & ~3;
              const def = (code[p] << 24) | (code[p + 1] << 16) | (code[p + 2] << 8) | code[p + 3];
              const lo = (code[p + 4] << 24) | (code[p + 5] << 16) | (code[p + 6] << 8) | code[p + 7];
              const hi = (code[p + 8] << 24) | (code[p + 9] << 16) | (code[p + 10] << 8) | code[p + 11];
              const key = stack[--sp];
              if (key < lo || key > hi) pc += def;
              else { p += 12 + (key - lo) * 4; pc += (code[p] << 24) | (code[p + 1] << 16) | (code[p + 2] << 8) | code[p + 3]; }
              break;
            }
            case 171: {
              let p = (pc + 4) & ~3;
              const def = (code[p] << 24) | (code[p + 1] << 16) | (code[p + 2] << 8) | code[p + 3];
              const n = (code[p + 4] << 24) | (code[p + 5] << 16) | (code[p + 6] << 8) | code[p + 7];
              const key = stack[--sp];
              p += 8;
              let lo = 0, hi = n - 1, target = def;
              while (lo <= hi) {
                const mid = (lo + hi) >> 1, q = p + mid * 8;
                const k = (code[q] << 24) | (code[q + 1] << 16) | (code[q + 2] << 8) | code[q + 3];
                if (k === key) { target = (code[q + 4] << 24) | (code[q + 5] << 16) | (code[q + 6] << 8) | code[q + 7]; break; }
                if (k < key) lo = mid + 1; else hi = mid - 1;
              }
              pc += target;
              break;
            }
            case 172: case 174: case 176: case 173: case 175: case 177: {
              let v, kind;
              if (op === 177) { v = undefined; kind = 0; }
              else if (op === 173 || op === 175) { v = stack[sp - 2]; kind = 2; }
              else { v = stack[sp - 1]; kind = 1; }
              frame.pc = pc; frame.sp = sp;
              if (vm.doReturn(t, frame, v, kind)) { t.state = 'dead'; return; }
              frame = frames[frames.length - 1];
              code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
              break;
            }
            case 178: { // getstatic
              const f = vm.fieldRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              if (f.cls.state !== 2) {
                frame.pc = pc; frame.sp = sp;
                if (!vm.initClass(t, f.cls)) {
                  frame = frames[frames.length - 1];
                  code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
                  break;
                }
              }
              stack[sp] = f.cls.sv[f.slot]; sp += f.wide ? 2 : 1; pc += 3; break;
            }
            case 179: { // putstatic
              const f = vm.fieldRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              if (f.cls.state !== 2) {
                frame.pc = pc; frame.sp = sp;
                if (!vm.initClass(t, f.cls)) {
                  frame = frames[frames.length - 1];
                  code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
                  break;
                }
              }
              sp -= f.wide ? 2 : 1; f.cls.sv[f.slot] = stack[sp]; pc += 3; break;
            }
            case 180: { // getfield
              const f = vm.fieldRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              const o = stack[sp - 1];
              stack[sp - 1] = o.f[f.slot];
              if (f.wide) sp++;
              pc += 3; break;
            }
            case 181: { // putfield
              const f = vm.fieldRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              let v;
              if (f.wide) { sp -= 2; v = stack[sp]; } else v = stack[--sp];
              const o = stack[--sp];
              o.f[f.slot] = v;
              pc += 3; break;
            }
            case 182: case 185: { // invokevirtual, invokeinterface
              const ref = vm.methodRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              const recv = stack[sp - ref.argSlots - 1];
              if (recv === null || recv === undefined) throw vm.throwNew('java/lang/NullPointerException', ref.name);
              const rc = typeof recv === 'string' ? vm.stringClass : recv.cls;
              const m = vm.findVirtual(rc, ref.key);
              if (m === null) throw vm.throwNew('java/lang/NoSuchMethodError', rc.javaName + '.' + ref.key);
              frame.pc = pc + (op === 182 ? 3 : 5); frame.sp = sp;
              const stop = vm.invoke(t, frame, m, ref.argSlots + 1, pc);
              frame = frames[frames.length - 1];
              code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
              if (stop) return;
              break;
            }
            case 183: { // invokespecial
              const ref = vm.methodRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              let m = ref.resolved;
              if (m === null) {
                m = vm.findMethod(ref.cls, ref.key);
                if (m === null) throw vm.throwNew('java/lang/NoSuchMethodError', ref.cls.javaName + '.' + ref.key);
                if (m.isAbstract) m = vm.findVirtual(ref.cls, ref.key) || m;
                ref.resolved = m;
              }
              if (stack[sp - ref.argSlots - 1] === null) throw vm.throwNew('java/lang/NullPointerException');
              frame.pc = pc + 3; frame.sp = sp;
              const stop = vm.invoke(t, frame, m, ref.argSlots + 1, pc);
              frame = frames[frames.length - 1];
              code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
              if (stop) return;
              break;
            }
            case 184: { // invokestatic
              const ref = vm.methodRef(cls, (code[pc + 1] << 8) | code[pc + 2]);
              let m = ref.resolved;
              if (m === null) {
                m = vm.findMethod(ref.cls, ref.key);
                if (m === null) throw vm.throwNew('java/lang/NoSuchMethodError', ref.cls.javaName + '.' + ref.key);
                ref.resolved = m;
              }
              if (m.cls.state !== 2) {
                frame.pc = pc; frame.sp = sp;
                if (!vm.initClass(t, m.cls)) {
                  frame = frames[frames.length - 1];
                  code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
                  break;
                }
              }
              frame.pc = pc + 3; frame.sp = sp;
              const stop = vm.invoke(t, frame, m, ref.argSlots, pc);
              frame = frames[frames.length - 1];
              code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
              if (stop) return;
              break;
            }
            case 187: { // new
              const c = vm.cpClass(cls, (code[pc + 1] << 8) | code[pc + 2]);
              if (c.state !== 2) {
                frame.pc = pc; frame.sp = sp;
                if (!vm.initClass(t, c)) {
                  frame = frames[frames.length - 1];
                  code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
                  break;
                }
              }
              if (c.isInterface || (c.access & ACC.ABSTRACT)) throw vm.throwNew('java/lang/InstantiationException', c.javaName);
              stack[sp++] = c === vm.stringClass ? new StrInit() : new JObject(c);
              pc += 3; break;
            }
            case 188: { // newarray
              const n = stack[sp - 1];
              let d;
              switch (code[pc + 1]) { case 4: d = 'Z'; break; case 5: d = 'C'; break; case 6: d = 'F'; break; case 7: d = 'D'; break;
                case 8: d = 'B'; break; case 9: d = 'S'; break; case 10: d = 'I'; break; default: d = 'J'; }
              stack[sp - 1] = vm.newArray(d, n);
              pc += 2; break;
            }
            case 189: { // anewarray
              const idx = (code[pc + 1] << 8) | code[pc + 2];
              const name = cls.cp[cls.cp[idx].nameIndex].value;
              stack[sp - 1] = vm.newArray(name[0] === '[' ? name : 'L' + name + ';', stack[sp - 1]);
              pc += 3; break;
            }
            case 190: stack[sp - 1] = stack[sp - 1].length; pc++; break;
            case 191: { // athrow
              const ex = stack[sp - 1];
              if (ex === null) throw vm.throwNew('java/lang/NullPointerException');
              throw new JavaThrow(ex);
            }
            case 192: { // checkcast
              const o = stack[sp - 1];
              if (o !== null) {
                const c = vm.cpClass(cls, (code[pc + 1] << 8) | code[pc + 2]);
                const oc = typeof o === 'string' ? vm.stringClass : o.cls;
                if (oc !== c && !vm.isAssignable(oc, c)) throw vm.throwNew('java/lang/ClassCastException', oc.javaName + ' cannot be cast to ' + c.javaName);
              }
              pc += 3; break;
            }
            case 193: { // instanceof
              const o = stack[sp - 1];
              if (o === null) stack[sp - 1] = 0;
              else {
                const c = vm.cpClass(cls, (code[pc + 1] << 8) | code[pc + 2]);
                const oc = typeof o === 'string' ? vm.stringClass : o.cls;
                stack[sp - 1] = (oc === c || vm.isAssignable(oc, c)) ? 1 : 0;
              }
              pc += 3; break;
            }
            case 194: { // monitorenter
              const o = stack[sp - 1];
              if (!vm.monitorEnter(t, o)) { frame.pc = pc; frame.sp = sp; return; }
              sp--; pc++; break;
            }
            case 195: vm.monitorExit(t, stack[--sp]); pc++; break;
            case 196: { // wide
              const op2 = code[pc + 1];
              const idx = (code[pc + 2] << 8) | code[pc + 3];
              switch (op2) {
                case 21: case 23: case 25: stack[sp++] = locals[idx]; pc += 4; break;
                case 22: case 24: stack[sp] = locals[idx]; sp += 2; pc += 4; break;
                case 54: case 56: case 58: locals[idx] = stack[--sp]; pc += 4; break;
                case 55: case 57: sp -= 2; locals[idx] = stack[sp]; pc += 4; break;
                case 132: locals[idx] = (locals[idx] + (((code[pc + 4] << 8) | code[pc + 5]) << 16 >> 16)) | 0; pc += 6; break;
                case 169: pc = locals[idx]; break;
                default: throw new Error('Bad wide opcode ' + op2);
              }
              break;
            }
            case 197: { // multianewarray
              const idx = (code[pc + 1] << 8) | code[pc + 2];
              const name = cls.cp[cls.cp[idx].nameIndex].value;
              const nd = code[pc + 3];
              const dims = new Array(nd);
              for (let i = nd - 1; i >= 0; i--) dims[i] = stack[--sp];
              for (const d of dims) if (d < 0) throw vm.throwNew('java/lang/NegativeArraySizeException', String(d));
              stack[sp++] = vm.multiArray(name, dims, 0);
              pc += 4; break;
            }
            case 198: pc += stack[--sp] === null ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 199: pc += stack[--sp] !== null ? ((code[pc + 1] << 8) | code[pc + 2]) << 16 >> 16 : 3; break;
            case 200: pc += (code[pc + 1] << 24) | (code[pc + 2] << 16) | (code[pc + 3] << 8) | code[pc + 4]; break;
            case 201: stack[sp++] = pc + 5; pc += (code[pc + 1] << 24) | (code[pc + 2] << 16) | (code[pc + 3] << 8) | code[pc + 4]; break;
            default:
              throw new Error('Unsupported opcode ' + op + ' in ' + frame.m.toString());
          }
        }
        frame.pc = pc; frame.sp = sp;
        this.stats.instructions += startBudget;
        return;
      } catch (e) {
        const ex = vm.toJavaException(e);
        frame.pc = opPc; frame.sp = sp;
        if (!vm.handleException(t, ex, true)) return;
        frame = frames[frames.length - 1];
        code = frame.code; stack = frame.stack; locals = frame.locals; pc = frame.pc; sp = frame.sp; cls = frame.cls;
      }
    }
  }
}
