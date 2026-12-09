// Reads a game's JAR (and optional JAD) and keeps recently used game files in memory.
import { readZip, parseManifest } from '../public/js/vm/zip.js';

const text = (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('latin1').decode(b); } };

function findFile(files, name) {
  name = name.replace(/^\/+/, '');
  if (files.has(name)) return files.get(name);
  for (const [k, v] of files) if (k.toLowerCase() === name.toLowerCase()) return v;
  return null;
}

// Returns { name, vendor, version, icon (PNG bytes or null), width, height, midlets }; throws if it is not a game.
export async function inspectJar(bytes, jadText) {
  let files;
  try { files = await readZip(bytes); } catch (e) { throw new Error('Bu .jar (ZIP) fayl emas'); }
  const mf = files.get('META-INF/MANIFEST.MF');
  const attrs = mf ? parseManifest(text(mf)) : new Map();
  if (jadText) for (const [k, v] of parseManifest(jadText)) attrs.set(k, v);
  const midlets = [];
  for (let i = 1; attrs.get('MIDlet-' + i); i++) midlets.push(attrs.get('MIDlet-' + i).split(',')[0].trim());
  const hasMidlet = midlets.length || [...files.keys()].some(n => n.endsWith('.class'));
  if (!hasMidlet) throw new Error('Bu faylda J2ME o\'yini topilmadi');
  const iconPath = (attrs.get('MIDlet-Icon') || (attrs.get('MIDlet-1') || '').split(',')[1] || '').trim();
  let icon = iconPath ? findFile(files, iconPath) : null;
  if (icon && (icon.length > 200000 || !(icon[0] === 0x89 && icon[1] === 0x50))) icon = null; // PNG only
  let width = 240, height = 320;
  const ds = attrs.get('Nokia-MIDlet-Original-Display-Size') || attrs.get('Nokia-MIDlet-Target-Display-Size');
  const m = ds && ds.match(/(\d+)\s*[,x]\s*(\d+)/);
  if (m) { width = +m[1]; height = +m[2]; }
  return {
    name: attrs.get('MIDlet-Name') || midlets[0] || '',
    vendor: attrs.get('MIDlet-Vendor') || '',
    version: attrs.get('MIDlet-Version') || '',
    jarUrl: attrs.get('MIDlet-Jar-URL') || '',
    icon: icon ? Buffer.from(icon) : null,
    width, height, midlets,
  };
}

export function inspectJad(jadText) {
  const a = parseManifest(jadText);
  return { name: a.get('MIDlet-Name') || '', jarUrl: (a.get('MIDlet-Jar-URL') || '').split('/').pop() };
}

// Small LRU cache of downloaded game files (keyed by Telegram file_id).
export class FileCache {
  constructor(maxBytes = 64 * 1024 * 1024) { this.max = maxBytes; this.size = 0; this.map = new Map(); this.pending = new Map(); }
  async get(key, load) {
    const hit = this.map.get(key);
    if (hit) { this.map.delete(key); this.map.set(key, hit); return hit; }
    if (this.pending.has(key)) return this.pending.get(key);
    const p = load().then(buf => {
      this.pending.delete(key);
      this.map.set(key, buf);
      this.size += buf.length;
      for (const [k, v] of this.map) { if (this.size <= this.max) break; this.map.delete(k); this.size -= v.length; }
      return buf;
    }, e => { this.pending.delete(key); throw e; });
    this.pending.set(key, p);
    return p;
  }
}
