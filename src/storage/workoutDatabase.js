import { appInitialState } from "../state/appInitialState.js";
import { assertPrepared, cycleKeys, decodeWorkout, prepareWorkoutWrite, sameValue } from "./workoutFormat.js";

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

export async function commitWorkout(db, attempt, firstWriteAllowed) {
  assertPrepared(attempt);
  return transact(db, stores, "readwrite", async tx => {
    const root = await readAuthority(tx);
    if (!sameValue(root, attempt.expected) || (!root && firstWriteAllowed && !firstWriteAllowed())) conflict();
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

// Transition and reset need the full workout and exact source pairs from one
// transaction. Ordinary edits continue to use the smaller differential check.
async function installation(tx) {
  const root = await readAuthority(tx);
  if (!root) return null;
  const store = tx.objectStore("sources");
  const [cycles, keys, values] = await Promise.all([
    result(tx.objectStore("cycles").getAll()), result(store.getAllKeys()), result(store.getAll()),
  ]);
  const sources = keys.map((key, i) => {
    if (typeof key !== "string" || typeof values[i] !== "string") conflict();
    return Object.freeze({ key, raw: values[i] });
  });
  Object.freeze(sources);
  if (root.phase !== "prepared") return { workout: decodeWorkout(root, cycles), sources };

  // Never hand a prepared record to the ordinary save queue as a valid base.
  const { sourceHash, ...fields } = root;
  if (!sources.length || root.generation !== 1 || root.revision !== 1 || typeof sourceHash !== "string") conflict();
  const { wrapper } = decodeWorkout({ ...fields, phase: "active" }, cycles);
  return { workout: { root, wrapper }, sources };
}

// Bind every original, including secondary and recovery records, to the
// preparation across reloads. JSON escaping preserves isolated UTF-16 units.
async function fingerprint(root, sources) {
  const text = JSON.stringify([root.installationId, root.lastWriteId, sources]);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function readInstallation(db) {
  const actual = await transact(db, stores, "readonly", installation);
  const root = actual?.workout.root;
  if (root?.phase === "prepared" && root.sourceHash !== await fingerprint(root, actual.sources)) conflict();
  return actual;
}

// transact() always settles the transaction, even on error. A lost acknowledgement
// can be resolved only by an independent read of this exact operation and contents.
async function verifiedChange(db, expected, next, change) {
  try {
    await transact(db, stores, "readwrite", async tx => {
      const current = await installation(tx);
      if (!sameValue(current, expected)) conflict();
      await change(tx);
      await result(tx.objectStore("meta").put(next.workout.root, "root"));
    });
  } catch (error) {
    if (error.name === "WorkoutConflictError") throw error;
    // The read below distinguishes our commit from an abort or a different writer.
  }
  const actual = await readInstallation(db);
  if (!sameValue(actual, next)) conflict();
  return actual;
}

export async function prepareInstallation(db, wrapper, sources, stillCurrent) {
  if (!sources.length) conflict();
  const { next, changes } = prepareWorkoutWrite(null, wrapper);
  const root = { ...next.root, phase: "prepared", sourceHash: await fingerprint(next.root, sources) };
  const prepared = { workout: { root, wrapper: next.wrapper }, sources };
  return verifiedChange(db, null, prepared, async tx => {
    if (!stillCurrent()) conflict();
    for (const { cycle } of changes) await result(tx.objectStore("cycles").add(cycle));
    for (const { key, raw } of sources) await result(tx.objectStore("sources").add(raw, key));
  });
}

function advance(root) {
  const revision = root.revision + 1;
  const lastWriteId = crypto.randomUUID();
  if (!Number.isSafeInteger(revision) || lastWriteId === root.lastWriteId) conflict();
  return { ...root, phase: "active", revision, lastWriteId };
}

export function activateInstallation(db, prepared, stillCurrent) {
  const { sourceHash, ...fields } = prepared.workout.root;
  if (fields.phase !== "prepared" || !sourceHash) conflict();
  const workout = { root: advance(fields), wrapper: prepared.workout.wrapper };
  return verifiedChange(db, prepared, { workout, sources: prepared.sources }, () => {
    if (!stillCurrent()) conflict();
  });
}

export function resetInstallation(db, expected) {
  const previous = expected.workout.root;
  const generation = previous.generation + 1;
  if (previous.phase !== "active" || !Number.isSafeInteger(generation)) conflict();
  const wrapper = { version: 2, state: appInitialState };
  const root = { ...advance(previous), generation, header: wrapper };
  return verifiedChange(db, expected, { workout: { root, wrapper }, sources: [] }, async tx => {
    await result(tx.objectStore("cycles").clear());
    await result(tx.objectStore("sources").clear());
  });
}
