/**
 * IndexedDB persistence wrapper for Story Engine (database: 'storyEngine', v1).
 * Includes transparent Blob -> ArrayBuffer fallback for WebKit quirks and object URL caching.
 */

const DB_NAME = 'storyEngine';
const DB_VERSION = 1;

let dbPromise = null;
const urlCache = new Map();

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('characters')) {
        const s = db.createObjectStore('characters', { keyPath: 'id' });
        s.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains('stories')) {
        const s = db.createObjectStore('stories', { keyPath: 'storyId' });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('images')) {
        const s = db.createObjectStore('images', { keyPath: 'id' });
        s.createIndex('storyId', 'storyId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

function idbReq(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IDB transaction aborted'));
  });
}

async function getAll(storeName) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return idbReq(tx.objectStore(storeName).getAll());
}

async function getOne(storeName, key) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return idbReq(tx.objectStore(storeName).get(key));
}

async function putOne(storeName, value) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  await txDone(tx);
  return value;
}

async function deleteOne(storeName, key) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

function revokeCachedUrl(id) {
  const url = urlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(id);
  }
}

export function revokeAllUrls() {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
}

function normalizeImageRecordRead(rec) {
  if (!rec) return null;
  if (rec.blob instanceof Blob) return rec;
  if (rec.blob && rec.blob.__ab) {
    return {
      ...rec,
      blob: new Blob([rec.blob.__ab], { type: rec.blob.type || 'image/png' }),
    };
  }
  return rec;
}

export const characters = {
  async list() {
    const items = await getAll('characters');
    return items.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it'));
  },
  get(id) {
    return getOne('characters', id);
  },
  put(character) {
    return putOne('characters', character);
  },
  remove(id) {
    return deleteOne('characters', id);
  },
};

export const stories = {
  /**
   * Lists story metadata sorted by updatedAt descending.
   */
  async list() {
    const all = await getAll('stories');
    return all
      .map((s) => {
        const lastTurn = s.turns?.length ? s.turns[s.turns.length - 1] : null;
        let coverImageId = lastTurn?.selectedImageId || null;
        if (!coverImageId && s.turns?.length) {
          for (let i = s.turns.length - 1; i >= 0; i -= 1) {
            if (s.turns[i].selectedImageId) {
              coverImageId = s.turns[i].selectedImageId;
              break;
            }
          }
        }
        return {
          storyId: s.storyId,
          title: s.title,
          updatedAt: s.updatedAt,
          createdAt: s.createdAt,
          turnsCount: s.turns?.length || 0,
          coverImageId,
          parentStoryId: s.parentStoryId || null,
          parentTitle: s.parentTitle || null,
          selectedStyle: s.selectedStyle,
        };
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  },
  async listFull() {
    return getAll('stories');
  },
  get(id) {
    return getOne('stories', id);
  },
  put(state) {
    return putOne('stories', state);
  },
  async remove(id) {
    await images.removeByStory(id);
    await deleteOne('stories', id);
  },
};

export const images = {
  async put(rec) {
    try {
      await putOne('images', rec);
    } catch {
      // Fallback for WebKit environments that reject storing Blobs directly in IDB
      if (rec.blob instanceof Blob) {
        const ab = await rec.blob.arrayBuffer();
        await putOne('images', {
          ...rec,
          blob: { __ab: ab, type: rec.blob.type || 'image/png' },
        });
      } else {
        throw new Error('Image store failed');
      }
    }
    return rec;
  },
  async get(id) {
    if (!id) return null;
    const rec = await getOne('images', id);
    return normalizeImageRecordRead(rec);
  },
  async listAll() {
    const items = await getAll('images');
    return items.map(normalizeImageRecordRead);
  },
  async listByStory(storyId) {
    const db = await openDb();
    const tx = db.transaction('images', 'readonly');
    const idx = tx.objectStore('images').index('storyId');
    const items = await idbReq(idx.getAll(storyId));
    return items.map(normalizeImageRecordRead);
  },
  async getUrl(id) {
    if (!id) return null;
    if (urlCache.has(id)) return urlCache.get(id);
    const rec = await this.get(id);
    if (!rec?.blob) return null;
    const url = URL.createObjectURL(rec.blob);
    urlCache.set(id, url);
    return url;
  },
  async removeMany(ids) {
    if (!ids?.length) return;
    const db = await openDb();
    const tx = db.transaction('images', 'readwrite');
    const store = tx.objectStore('images');
    for (const id of ids) {
      store.delete(id);
      revokeCachedUrl(id);
    }
    await txDone(tx);
  },
  async removeByStory(storyId) {
    const list = await this.listByStory(storyId);
    if (!list.length) return;
    await this.removeMany(list.map((r) => r.id));
  },
};

export const meta = {
  async get(key, fallback = null) {
    const rec = await getOne('meta', key);
    return rec ? rec.value : fallback;
  },
  async set(key, value) {
    await putOne('meta', { key, value });
    return value;
  },
};

export async function clearAllStores() {
  const db = await openDb();
  const tx = db.transaction(['characters', 'stories', 'images', 'meta'], 'readwrite');
  tx.objectStore('characters').clear();
  tx.objectStore('stories').clear();
  tx.objectStore('images').clear();
  tx.objectStore('meta').clear();
  await txDone(tx);
  revokeAllUrls();
}

export async function estimateUsage() {
  try {
    if (navigator.storage?.estimate) {
      return await navigator.storage.estimate();
    }
  } catch {
    // ignore
  }
  return null;
}

export async function requestPersist() {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return null;
}
