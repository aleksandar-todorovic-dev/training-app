import { appInitialState } from "../state/appInitialState.js";
import { selectStoredAppState } from "./appStateMigration.js";
import { WORKOUT_STORAGE_KEYS } from "./appStateStorage.js";
import { listWorkoutKeys, readWorkoutRecord } from "./workoutDatabase.js";
import { sameValue } from "./workoutFormat.js";

const { v1, v2, reset, recoveryPrefix } = WORKOUT_STORAGE_KEYS;

export function isWorkoutSource(key) {
  return key === null || [v1, v2, reset].includes(key) || key.startsWith(recoveryPrefix);
}

// A best-effort capture is useful for export, but cannot prove absence. Keep
// reading independent keys after a failure and reject unstable enumeration.
export function inspectLegacy(originals = []) {
  // A successful null read proves absence. A failed read supplies no evidence.
  const observed = new Map();
  const records = [];
  const keys = new Set();
  let complete = true;
  let storage;
  try { storage = window.localStorage; }
  catch { return { records, complete: false, observed }; }
  try {
    const length = storage.length;
    for (let i = 0; i < length; i++) {
      try {
        const key = storage.key(i);
        if (typeof key !== "string" || keys.has(key)) complete = false;
        else keys.add(key);
      } catch { complete = false; }
    }
    if (storage.length !== length) complete = false;
  } catch { complete = false; }
  const relevant = new Set([v2, v1, reset, ...Array.from(keys).filter(key => key.startsWith(recoveryPrefix))]);
  for (const { key } of originals) {
    if (key.startsWith(recoveryPrefix)) relevant.add(key);
  }
  for (const key of relevant) {
    try {
      const raw = storage.getItem(key);
      if (raw === null || typeof raw === "string") observed.set(key, raw);
      if (keys.has(key) !== (raw !== null)) complete = false;
      if (typeof raw === "string") records.push(Object.freeze({ key, raw }));
      else if (raw !== null) complete = false;
    } catch { complete = false; }
  }
  return { records: Object.freeze(records), complete, observed };
}

export function legacyDiffers(originals, { sources, observed }) {
  if (sources) return !sameValue(originals, sources);
  const expected = new Map(originals.map(({ key, raw }) => [key, raw]));
  for (const [key, raw] of observed) {
    if ((expected.get(key) ?? null) !== raw) return true;
  }
  return false;
}

export function rememberRecords(previous, records) {
  const added = [];
  for (const { key, raw } of records) {
    if (typeof raw === "string" && !previous.some(item => sameValue(item.key, key) && item.raw === raw) &&
        !added.some(item => sameValue(item.key, key) && item.raw === raw)) added.push({ key, raw });
  }
  return added.length ? [...previous, ...added] : previous;
}

// IDB string keys sort by code unit. Selection never depends on that order.
export function sortedSources(records) {
  return [...records].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export function legacyChoice(sources) {
  const values = new Map(sources.map(({ key, raw }) => [key, raw]));
  const selected = selectStoredAppState({ v1: values.get(v1) ?? null, v2: values.get(v2) ?? null });
  const wrapper = selected.wrapper ?? selected.candidate;
  if (!values.has(reset) && wrapper) return { source: selected.source, wrapper };
  return {
    source: "empty", wrapper: { version: 2, state: appInitialState },
    reason: values.has(reset) ? "reset" : selected.source === "fresh" ? "recovery" : selected.source,
  };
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
