export function openDB(name, version, upgradeCallback) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (upgradeCallback) {
        upgradeCallback(db, event.oldVersion, event.newVersion, request.transaction);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka IndexedDB'));
  });
}

function wrapRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Operasi IndexedDB gagal'));
  });
}

export function getRecord(db, storeName, key) {
  const tx = db.transaction(storeName, 'readonly');
  return wrapRequest(tx.objectStore(storeName).get(key));
}

export function getAllRecords(db, storeName) {
  const tx = db.transaction(storeName, 'readonly');
  return wrapRequest(tx.objectStore(storeName).getAll());
}

export function getByIndex(db, storeName, indexName, query) {
  const tx = db.transaction(storeName, 'readonly');
  return wrapRequest(tx.objectStore(storeName).index(indexName).getAll(query));
}

export function putRecord(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan data'));
    tx.objectStore(storeName).put(value);
  });
}

export function putManyRecords(db, storeName, values) {
  if (!values || values.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of values) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan batch data'));
  });
}

export function deleteRecord(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus data'));
    tx.objectStore(storeName).delete(key);
  });
}

export function clearStore(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal mengosongkan store'));
    tx.objectStore(storeName).clear();
  });
}
