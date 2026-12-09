// Java class file parser.

function decodeMUTF8(b) {
  let s = '';
  for (let i = 0; i < b.length;) {
    const x = b[i++];
    if (x < 0x80) s += String.fromCharCode(x);
    else if ((x & 0xe0) === 0xc0) s += String.fromCharCode(((x & 0x1f) << 6) | (b[i++] & 0x3f));
    else { const y = b[i++], z = b[i++]; s += String.fromCharCode(((x & 0x0f) << 12) | ((y & 0x3f) << 6) | (z & 0x3f)); }
  }
  return s;
}

export const ACC = { PUBLIC: 1, PRIVATE: 2, PROTECTED: 4, STATIC: 8, FINAL: 0x10, SYNCHRONIZED: 0x20, SUPER: 0x20, NATIVE: 0x100, INTERFACE: 0x200, ABSTRACT: 0x400 };

export function parseClass(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const u1 = () => bytes[p++];
  const u2 = () => { const v = dv.getUint16(p); p += 2; return v; };
  const u4 = () => { const v = dv.getUint32(p); p += 4; return v; };
  if (u4() !== 0xCAFEBABE) throw new Error('Bad class magic');
  const minor = u2(), major = u2();
  const n = u2();
  const cp = new Array(n);
  for (let i = 1; i < n; i++) {
    const tag = u1();
    switch (tag) {
      case 1: { const len = u2(); cp[i] = { tag, value: decodeMUTF8(bytes.subarray(p, p + len)) }; p += len; break; }
      case 3: cp[i] = { tag, value: dv.getInt32(p) }; p += 4; break;
      case 4: cp[i] = { tag, value: dv.getFloat32(p) }; p += 4; break;
      case 5: cp[i] = { tag, value: dv.getBigInt64(p) }; p += 8; i++; break;
      case 6: cp[i] = { tag, value: dv.getFloat64(p) }; p += 8; i++; break;
      case 7: cp[i] = { tag, nameIndex: u2() }; break;
      case 8: cp[i] = { tag, stringIndex: u2() }; break;
      case 9: case 10: case 11: cp[i] = { tag, classIndex: u2(), ntIndex: u2() }; break;
      case 12: cp[i] = { tag, nameIndex: u2(), descIndex: u2() }; break;
      case 15: cp[i] = { tag }; p += 3; break;
      case 16: cp[i] = { tag }; p += 2; break;
      case 17: case 18: cp[i] = { tag }; p += 4; break;
      case 19: case 20: cp[i] = { tag }; p += 2; break;
      default: throw new Error('Bad constant pool tag ' + tag + ' at ' + i);
    }
  }
  const utf = i => cp[i].value;
  const access = u2();
  const thisClass = utf(cp[u2()].nameIndex);
  const superIdx = u2();
  const superClass = superIdx ? utf(cp[superIdx].nameIndex) : null;
  const interfaces = [];
  for (let i = u2(); i > 0; i--) interfaces.push(utf(cp[u2()].nameIndex));

  const readAttrs = (handler) => {
    for (let i = u2(); i > 0; i--) {
      const name = utf(u2()), len = u4(), end = p + len;
      handler(name, len);
      p = end;
    }
  };

  const fields = [];
  for (let i = u2(); i > 0; i--) {
    const f = { access: u2(), name: utf(u2()), desc: utf(u2()), constant: undefined };
    readAttrs((name) => {
      if (name === 'ConstantValue') {
        const c = cp[u2()];
        f.constant = c.tag === 8 ? utf(c.stringIndex) : c.value;
      }
    });
    fields.push(f);
  }
  const methods = [];
  for (let i = u2(); i > 0; i--) {
    const m = { access: u2(), name: utf(u2()), desc: utf(u2()), code: null };
    readAttrs((name) => {
      if (name === 'Code') {
        const maxStack = u2(), maxLocals = u2(), len = u4();
        const code = bytes.slice(p, p + len); p += len;
        const handlers = [];
        for (let j = u2(); j > 0; j--) handlers.push({ start: u2(), end: u2(), handler: u2(), catchType: u2() });
        m.code = { maxStack, maxLocals, code, handlers };
      }
    });
    methods.push(m);
  }
  return { major, minor, cp, access, name: thisClass, superName: superClass, interfaces, fields, methods };
}
