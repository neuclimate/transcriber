((root) => {
  const DB_NAME = "SevakshetraOfflineDB";
  const DB_VERSION = 1;
  const STORE_MEETINGS = "meetings";
  const STORE_CURRENT = "currentTranscript";

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MEETINGS)) {
          db.createObjectStore(STORE_MEETINGS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_CURRENT)) {
          db.createObjectStore(STORE_CURRENT, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCurrentTranscript(entries) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CURRENT, "readwrite");
      tx.objectStore(STORE_CURRENT).put({ key: "active", entries });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadCurrentTranscript() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CURRENT, "readonly");
      const req = tx.objectStore(STORE_CURRENT).get("active");
      req.onsuccess = () => resolve((req.result && req.result.entries) || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveMeeting(meeting) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEETINGS, "readwrite");
      tx.objectStore(STORE_MEETINGS).put(meeting);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function listMeetings() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEETINGS, "readonly");
      const req = tx.objectStore(STORE_MEETINGS).getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteMeeting(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEETINGS, "readwrite");
      tx.objectStore(STORE_MEETINGS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  root.SevakshetraOfflineDB = {
    saveCurrentTranscript,
    loadCurrentTranscript,
    saveMeeting,
    listMeetings,
    deleteMeeting
  };
})(globalThis);
