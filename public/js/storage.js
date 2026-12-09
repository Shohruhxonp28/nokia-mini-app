// Game saves (RMS): kept on the device (IndexedDB, or localStorage if that fails) and mirrored to
// Telegram CloudStorage, which belongs to the user's Telegram account and survives cleared app data.
const DB_NAME = 'j2me-games';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    }).catch(e => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  });
}

// ---- device copy
const LS = (id) => 'j2me-save-' + id;
async function localGet(id) {
  try {
    const r = await tx('saves', 'readonly', s => s.get(id));
    if (r) return { data: r.data, time: r.time || 0 };
  } catch (e) { /* fall through to localStorage */ }
  try { const s = localStorage.getItem(LS(id)); if (s) return JSON.parse(s); } catch (e) { /* ignore */ }
  return null;
}
async function localPut(id, data, time) {
  try { await tx('saves', 'readwrite', s => s.put({ id, data, time })); return; } catch (e) { /* fall back */ }
  try { localStorage.setItem(LS(id), JSON.stringify({ data, time })); } catch (e) { console.warn('save: device storage failed', e); }
}
async function localDelete(id) {
  try { await tx('saves', 'readwrite', s => s.delete(id)); } catch (e) { /* ignore */ }
  try { localStorage.removeItem(LS(id)); } catch (e) { /* ignore */ }
}

// ---- Telegram CloudStorage copy (values ≤ 4096 chars, so the JSON is split into chunks)
const CHUNK = 4000, MAX_CHUNKS = 200;
function cloud() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.CloudStorage || !tg.initData || !(tg.isVersionAtLeast && tg.isVersionAtLeast('6.9'))) return null;
  return tg.CloudStorage;
}
function call(fn) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 4000);
    try { fn((err, v) => { clearTimeout(timer); resolve(err ? null : v); }); } catch (e) { clearTimeout(timer); resolve(null); }
  });
}
const ckey = (id) => 's_' + id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);

async function cloudGet(id) {
  const c = cloud();
  if (!c) return null;
  const k = ckey(id);
  const meta = await call(cb => c.getItem(k, cb));
  if (!meta) return null;
  const [n, time] = meta.split('|').map(Number);
  if (!(n > 0)) return null;
  const keys = Array.from({ length: n }, (_, i) => k + '_' + i);
  const vals = await call(cb => c.getItems(keys, cb));
  if (!vals) return null;
  let s = '';
  for (const key of keys) { if (typeof vals[key] !== 'string') return null; s += vals[key]; }
  try { return { data: JSON.parse(s), time: time || 0 }; } catch (e) { return null; }
}
async function cloudPut(id, data, time) {
  const c = cloud();
  if (!c) return;
  const k = ckey(id), s = JSON.stringify(data);
  const n = Math.ceil(s.length / CHUNK) || 1;
  if (n > MAX_CHUNKS) return;
  const oldMeta = await call(cb => c.getItem(k, cb));
  const oldN = oldMeta ? +oldMeta.split('|')[0] || 0 : 0;
  for (let i = 0; i < n; i++) {
    if ((await call(cb => c.setItem(k + '_' + i, s.slice(i * CHUNK, (i + 1) * CHUNK), cb))) === null) return;
  }
  await call(cb => c.setItem(k, n + '|' + time, cb));
  if (oldN > n) await call(cb => c.removeItems(Array.from({ length: oldN - n }, (_, i) => k + '_' + (n + i)), cb));
}
async function cloudDelete(id) {
  const c = cloud();
  if (!c) return;
  const k = ckey(id);
  const meta = await call(cb => c.getItem(k, cb));
  const n = meta ? +meta.split('|')[0] || 0 : 0;
  await call(cb => c.removeItems([k, ...Array.from({ length: n }, (_, i) => k + '_' + i)], cb));
}

// one write at a time per game, so chunks of two saves never mix
const chains = new Map();
function serial(id, fn) {
  const p = (chains.get(id) || Promise.resolve()).then(fn, fn);
  chains.set(id, p.catch(() => {}));
  return p;
}

export const saves = {
  async get(id) {
    const [a, b] = await Promise.all([localGet(id), cloudGet(id)]);
    if (b && (!a || b.time > a.time)) { localPut(id, b.data, b.time); return b.data; }
    return a ? a.data : null;
  },
  put(id, data) {
    const time = Date.now();
    return serial(id, async () => { await localPut(id, data, time); await cloudPut(id, data, time); });
  },
  delete(id) { return serial(id, async () => { await localDelete(id); await cloudDelete(id); }); },
};

// Ask the browser not to evict our storage under pressure.
export function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* ignore */ }
}
