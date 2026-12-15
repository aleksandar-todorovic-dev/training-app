import { assertPrepared, cycleKeys, decodeWorkout, sameValue } from "./workoutFormat.js";

const schema = 1;
const stores = ["cycles", "meta", "sources"];
const cyclePath = ["planId", "cycleNumber"];

function checkSchema(tx) {
  if (tx.db.version !== schema || !sameValue(Array.from(tx.db.objectStoreNames), stores)) {
    throw new Error("Unsupported workout schema");
  }
  for (const name of stores) {
    const store = tx.objectStore(name);
    if (store.autoIncrement || store.indexNames.length ||
        !sameValue(store.keyPath, name === "cycles" ? cyclePath : null)) {
      throw new Error("Unsupported workout store");
    }
  }
}

export function openWorkoutDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, schema);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Workout database blocked"));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = event => {
      if (blocked || event.oldVersion !== 0) return request.transaction.abort();
      request.result.createObjectStore("meta");
      request.result.createObjectStore("cycles", { keyPath: cyclePath });
      request.result.createObjectStore("sources");
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      try {
        checkSchema(db.transaction(stores));
        resolve(db);
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Await only requests from this transaction. A successful request is not a commit.
async function transact(db, names, mode, work) {
  const tx = db.transaction(names, mode);
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
  });
  try {
    const value = await work(tx);
    await finished;
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* Already settled. */ }
    await finished.catch(() => {});
    throw error;
  }
}

// Each recovery read is independent. Enumeration and values may span revisions.
export function listWorkoutKeys(db, store) {
  return transact(db, store, "readonly", tx => result(tx.objectStore(store).getAllKeys()));
}

export function readWorkoutRecord(db, store, key) {
  return transact(db, store, "readonly", async tx => {
    const cursor = await result(tx.objectStore(store).openCursor(IDBKeyRange.only(key)));
    return cursor ? { key: cursor.key, value: cursor.value } : null;
  });
}

function conflict() {
  throw new DOMException("Workout authority or records changed", "WorkoutConflictError");
}

async function readAuthority(tx) {
  checkSchema(tx);
  const meta = tx.objectStore("meta");
  const cycles = tx.objectStore("cycles");
  const [root, metaKeys, keys] = await Promise.all([
    result(meta.get("root")), result(meta.getAllKeys()), result(cycles.getAllKeys()),
  ]);
  if (!metaKeys.length) {
    if (keys.length || await result(tx.objectStore("sources").count())) conflict();
    return null;
  }
  if (!sameValue(metaKeys, ["root"]) || !root) conflict();
  const expected = cycleKeys(root.header).sort((a, b) => indexedDB.cmp(a, b));
  if (!sameValue(keys, expected)) conflict();
  return root;
}

export async function readWorkout(db) {
  const data = await transact(db, stores, "readonly", async tx => {
    const root = await readAuthority(tx);
    if (!root) return null;
    const cycles = await result(tx.objectStore("cycles").getAll());
    return { root, cycles };
  });
  return data && decodeWorkout(data.root, data.cycles);
}

export async function commitWorkout(db, attempt) {
  assertPrepared(attempt);
  return transact(db, stores, "readwrite", async tx => {
    const root = await readAuthority(tx);
    if (!sameValue(root, attempt.expected)) conflict();
    const cycles = tx.objectStore("cycles");
    for (const { before, cycle } of attempt.changes) {
      if (before) {
        const stored = await result(cycles.get([cycle.planId, cycle.cycleNumber]));
        if (!sameValue(stored, before)) conflict();
        await result(cycles.put(cycle));
      } else {
        // Exact base membership plus add() protects new slots against replacement.
        await result(cycles.add(cycle));
      }
    }
    await result(tx.objectStore("meta").put(attempt.next.root, "root"));
    return attempt.next;
  });
}
