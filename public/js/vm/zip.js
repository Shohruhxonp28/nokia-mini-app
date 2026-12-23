// Minimal ZIP (JAR) reader. Supports stored and deflated entries.

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('DecompressionStream not supported');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(buf) {
  const data = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // find End Of Central Directory
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP/JAR file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const jobs = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = data.subarray(start, start + csize);
    if (method === 0) files.set(name, raw.slice());
    else if (method === 8) {
      jobs.push(inflateRaw(raw).then(b => files.set(name, b), e => console.warn('zip: cannot inflate', name, e)));
    } else console.warn('zip: unsupported method', method, name);
    void usize;
  }
  await Promise.all(jobs);
  return files;
}

// Parse a MANIFEST.MF or JAD file into a Map of attributes.
export function parseManifest(text) {
  const attrs = new Map();
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let last = null;
  for (const line of lines) {
    if (line.startsWith(' ') && last) { attrs.set(last, attrs.get(last) + line.slice(1)); continue; }
    const i = line.indexOf(':');
    if (i <= 0) continue;
    last = line.slice(0, i).trim();
    attrs.set(last, line.slice(i + 1).trim());
  }
  return attrs;
}

// Reads the "MIDlet-<n>: name, icon, class" entries. Many repacked games have a broken entry
// (a missing comma, a class that is not there), so the class is checked against the files of the JAR.
export function parseMidlets(attrs, files) {
  const has = (c) => !!c && files.has(c.replace(/\./g, '/') + '.class');
  const midlets = [];
  for (let i = 1; i < 50; i++) {
    const v = attrs.get('MIDlet-' + i);
    if (!v) break;
    const parts = v.split(',').map(s => s.trim());
    let at = parts.length - 1;
    while (at > 0 && !has(parts[at])) at--;
    const cls = at > 0 ? parts[at] : has(parts[0]) ? parts[0] : '';
    const rest = cls ? parts.slice(0, at) : parts.length > 2 ? parts.slice(0, -1) : parts;
    let icon = rest.length > 1 ? rest.pop() : '', name = rest.join(', ');
    const m = !icon && name.match(/^(.*?)\s*(\/?[^\s\/]\S*\.png)$/i);
    if (m) { name = m[1]; icon = m[2]; }
    midlets.push({ name: name || attrs.get('MIDlet-Name') || 'MIDlet', icon, cls });
  }
  if (!midlets.some(m => m.cls)) {
    // no usable entry: guess a class that extends MIDlet (look for the string in class files)
    for (const [file, data] of files) {
      if (!file.endsWith('.class')) continue;
      const s = new TextDecoder('latin1').decode(data);
      if (!s.includes('javax/microedition/midlet/MIDlet') || !s.includes('startApp')) continue;
      const cls = file.slice(0, -6).replace(/\//g, '.');
      if (midlets.length) midlets[0].cls = cls; else midlets.push({ name: attrs.get('MIDlet-Name') || cls, icon: '', cls });
      break;
    }
  }
  return midlets;
}
