// IndexedDB storage for the game library and game saves (RMS).
const DB_NAME = 'j2me-games';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  });
}

export const storage = {
  listGames: () => tx('games', 'readonly', s => s.getAll()),
  getGame: (id) => tx('games', 'readonly', s => s.get(id)),
  putGame: (g) => tx('games', 'readwrite', s => s.put(g)),
  deleteGame: async (id) => { await tx('games', 'readwrite', s => s.delete(id)); await tx('saves', 'readwrite', s => s.delete(id)); },
  getSave: async (id) => { const r = await tx('saves', 'readonly', s => s.get(id)); return r ? r.data : null; },
  putSave: (id, data) => tx('saves', 'readwrite', s => s.put({ id, data, time: Date.now() })),
  deleteSave: (id) => tx('saves', 'readwrite', s => s.delete(id)),
};

export function hashBytes(buf) {
  const b = new Uint8Array(buf);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i], 16777619);
    h2 = Math.imul(h2 + b[i], 2246822519) ^ (h2 >>> 13);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + b.length.toString(16);
}
