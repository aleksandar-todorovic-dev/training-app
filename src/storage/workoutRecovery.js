import { captureResetRecords, WORKOUT_STORAGE_KEYS } from "./appStateStorage.js";
import { listWorkoutKeys, readWorkoutRecord } from "./workoutDatabase.js";
import { sameValue } from "./workoutFormat.js";

const { v1, v2, reset, recoveryPrefix } = WORKOUT_STORAGE_KEYS;

export function isWorkoutSource(key) {
  return key === null || [v1, v2, reset].includes(key) || key.startsWith(recoveryPrefix);
}

// Absence must be proven before treating an empty database as a fresh profile.
// Existing records can be exported here. Transition and reset are separate operations.
export function hasNoLegacyData() {
  const storage = window.localStorage;
  if ([v1, v2, reset].some(key => storage.getItem(key) !== null)) return false;
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key === null || key.startsWith(recoveryPrefix)) return false;
  }
  return true;
}

export function captureLegacy(previous) {
  try { return captureResetRecords(window.localStorage, previous); }
  catch { return previous; }
}

// Never upgrade or initialize an unknown database to recover records.
function openExisting(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error("Recovery blocked")); };
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Each value has its own read transaction. A failed key must not hide other records.
async function collect(db, store, accept) {
  let keys;
  try { keys = await listWorkoutKeys(db, store); }
  catch { keys = store === "meta" ? ["root"] : []; }
  for (const key of keys) {
    try {
      const record = await readWorkoutRecord(db, store, key);
      if (record) accept({ store, ...record });
    } catch { /* Continue with independently readable values. */ }
  }
}

export function collectOriginals(db, accept) {
  return collect(db, "sources", record => {
    if (typeof record.value === "string") accept(record.key, record.value);
  });
}

export async function collectRecovery(name, accept) {
  const db = await openExisting(name);
  const records = [];
  try {
    for (const store of ["sources", "meta", "cycles"]) {
      await collect(db, store, record => {
        if (store === "sources" && typeof record.value === "string") {
          accept(record.key, record.value);
        } else if (sameValue(record, JSON.parse(JSON.stringify(record)))) {
          records.push(record);
        }
      });
    }
    return records.length ? JSON.stringify({ partial: true, records }) : null;
  } finally {
    db.close();
  }
}
