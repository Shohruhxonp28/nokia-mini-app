// Builds public/games/catalog.json from the .jar (and optional .jad) files in public/games/.
// Run at deploy time (Render build command / GitHub Pages workflow):  node tools/build-catalog.js
//
// Optional public/games/config.json overrides entries by file name, e.g.
//   { "ilon.jar": { "name": "Ilon", "width": 176, "height": 208, "order": 1, "hidden": false } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip, parseManifest } from '../public/js/vm/zip.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'public', 'games');
const iconDir = path.join(dir, 'icons');
fs.mkdirSync(iconDir, { recursive: true });

let config = {};
const cfgPath = path.join(dir, 'config.json');
if (fs.existsSync(cfgPath)) {
  try { config = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) { console.error('config.json o\'qilmadi:', e.message); process.exitCode = 1; }
}

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'game';
const findFile = (files, name) => {
  name = name.replace(/^\/+/, '');
  if (files.has(name)) return files.get(name);
  for (const [k, v] of files) if (k.toLowerCase() === name.toLowerCase()) return v;
  return null;
};
const decodeText = (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('latin1').decode(b); } };

const jars = fs.readdirSync(dir).filter(f => /\.jar$/i.test(f)).sort((a, b) => a.localeCompare(b));
const used = new Set();
const games = [];
for (const icon of fs.readdirSync(iconDir)) fs.unlinkSync(path.join(iconDir, icon));

for (const file of jars) {
  const over = config[file] || {};
  if (over.hidden) continue;
  const base = file.replace(/\.jar$/i, '');
  const jadFile = fs.readdirSync(dir).find(f => f.toLowerCase() === (base + '.jad').toLowerCase()) || null;
  const bytes = fs.readFileSync(path.join(dir, file));
  let files;
  try { files = await readZip(bytes); } catch (e) { console.warn(`! ${file}: JAR emas (${e.message}), o'tkazib yuborildi`); continue; }
  const mf = files.get('META-INF/MANIFEST.MF');
  const attrs = mf ? parseManifest(decodeText(mf)) : new Map();
  if (jadFile) for (const [k, v] of parseManifest(decodeText(fs.readFileSync(path.join(dir, jadFile))))) attrs.set(k, v);
  const midlets = [];
  for (let i = 1; attrs.get('MIDlet-' + i); i++) midlets.push(attrs.get('MIDlet-' + i).split(',')[0].trim());

  let id = slug(base);
  while (used.has(id)) id += '-2';
  used.add(id);

  let icon = null;
  const iconPath = (attrs.get('MIDlet-Icon') || (attrs.get('MIDlet-1') || '').split(',')[1] || '').trim();
  const iconBytes = iconPath ? findFile(files, iconPath) : null;
  if (iconBytes && iconBytes.length < 200000) {
    icon = `icons/${id}.png`;
    fs.writeFileSync(path.join(dir, icon), iconBytes);
  }
  let size = null;
  const ds = attrs.get('Nokia-MIDlet-Original-Display-Size') || attrs.get('Nokia-MIDlet-Target-Display-Size');
  if (ds) { const m = ds.match(/(\d+)\s*[,x]\s*(\d+)/); if (m) size = [+m[1], +m[2]]; }

  games.push({
    id,
    file,
    jad: jadFile,
    name: over.name || attrs.get('MIDlet-Name') || midlets[0] || base,
    vendor: over.vendor || attrs.get('MIDlet-Vendor') || '',
    version: attrs.get('MIDlet-Version') || '',
    icon,
    width: over.width || (size ? size[0] : 240),
    height: over.height || (size ? size[1] : 320),
    size: bytes.length,
    order: over.order ?? 1000,
    v: (fs.statSync(path.join(dir, file)).size).toString(36) + '-' + hash(bytes),
  });
  console.log(`+ ${file} → ${games[games.length - 1].name}`);
}

games.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
for (const g of games) delete g.order;
fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ games }, null, 1) + '\n');
console.log(`catalog.json: ${games.length} ta o'yin`);

function hash(b) {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619);
  return (h >>> 0).toString(36);
}
