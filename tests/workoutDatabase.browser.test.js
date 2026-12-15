import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);

// Runs as a native module in a disposable Chrome profile. No Vite, application or provider.
async function exercise() {
  const { openWorkoutDatabase, readWorkout, commitWorkout, listWorkoutKeys, readWorkoutRecord } =
    await import("/storage/workoutDatabase.js");
  const { prepareWorkoutWrite } = await import("/storage/workoutFormat.js");
  const check = (condition, label) => { if (!condition) throw Error(label); };
  const rejected = async (promise, label) => {
    try { await promise; } catch (error) { return error.name; }
    throw Error("Unexpected success: " + label);
  };
  const cycle = (planId, cycleNumber, completedAt = null) => ({
    planId, cycleNumber, currentDayId: "day", startedAt: null, completedAt, dayLogs: {},
    opaque: { future: ["", 0, null, " 00 ", "\ud800"] },
  });
  const initial = { version: 2, state: { selectedPlanId: "bulk", progressByPlan: {
    bulk: { currentCycleNumber: 5, cycles: { 1: cycle("bulk", 1, "old"), 5: cycle("bulk", 5) } },
    cut: { currentCycleNumber: 1, cycles: { 1: cycle("cut", 1) } },
  } } };
  const name = crypto.randomUUID();
  const db = await openWorkoutDatabase(name);
  const peer = await openWorkoutDatabase(name);
  const raw = (store, work) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    work(tx.objectStore(store));
  });
  const read = async (store, key) => (await readWorkoutRecord(peer, store, key))?.value;
  const edit = (base, plan, text) => {
    const copy = structuredClone(base.wrapper);
    const p = copy.state.progressByPlan[plan];
    p.cycles[p.currentCycleNumber].text = text;
    return prepareWorkoutWrite(base, copy);
  };
  check(await readWorkout(db) === null, "empty store");
  const first = prepareWorkoutWrite(null, initial);
  const original = '  {"raw":"\ud800"}\r\n';
  await raw("sources", s => s.add(original, "raw"));
  await rejected(readWorkout(db), "source without root");
  await rejected(commitWorkout(peer, first), "first write on nonempty database");
  check(await read("sources", "raw") === original, "orphan source lost");
  await raw("sources", s => s.delete("raw"));
  await commitWorkout(db, first);
  await rejected(commitWorkout(peer, prepareWorkoutWrite(null, initial)), "duplicate initial write");
  await raw("sources", s => s.add(original, "raw"));
  const winners = [];
  for (const winner of ["bulk", "cut"]) {
    const a = await readWorkout(db);
    const b = await readWorkout(peer);
    const left = () => commitWorkout(db, edit(a, "bulk", winner));
    const right = () => commitWorkout(peer, edit(b, "cut", winner));
    const results = await Promise.allSettled(winner === "bulk" ? [left(), right()] : [right(), left()]);
    check(results[0].status === "fulfilled" && results[1].reason?.name === "WorkoutConflictError", "race " + winner);
    const actual = await readWorkout(peer);
    check(actual.root.revision === a.root.revision + 1 &&
      actual.root.lastWriteId === results[0].value.root.lastWriteId, "winner identity");
    winners.push(actual.wrapper);
  }

  const base = await readWorkout(db);
  const next = structuredClone(base.wrapper);
  const bulk = next.state.progressByPlan.bulk;
  bulk.cycles[5].completedAt = "done";
  bulk.cycles[5].final = "0";
  bulk.cycles[6] = cycle("bulk", 6);
  bulk.currentCycleNumber = 6;
  const batch = prepareWorkoutWrite(base, next);
  const attempt = edit(base, "bulk", "later");
  await rejected(commitWorkout(db, { ...attempt, changes: [] }), "unverified attempt");
  const archiveEdit = structuredClone(next);
  archiveEdit.state.progressByPlan.bulk.cycles[1].opaque.future[0] = "changed";
  await rejected(Promise.resolve().then(() => prepareWorkoutWrite(base, archiveEdit)), "archive edit");
  const old = initial.state.progressByPlan.bulk.cycles[1];
  for (const patch of [{ installationId: "other" }, { generation: 2 }, { revision: 9 },
    { lastWriteId: "different" }, { phase: "resetting" }, { protocol: 99 }, { format: 99 }]) {
    const altered = { ...base.root, ...patch };
    await raw("meta", s => s.put(altered, "root"));
    await rejected(commitWorkout(db, attempt), Object.keys(patch)[0]);
    check((await read("meta", "root"))[Object.keys(patch)[0]] === Object.values(patch)[0], "root overwritten");
    if (patch.protocol || patch.format || patch.phase) await rejected(readWorkout(peer), "unsupported read");
  }
  await raw("meta", s => s.put(base.root, "root"));
  for (const substitute of [null, cycle("bulk", 3), { ...old, dayLogs: [] }]) {
    await raw("cycles", s => {
      s.delete(["bulk", 1]);
      if (substitute) s.add(substitute);
    });
    await rejected(readWorkout(db), "damaged history");
    if (substitute?.cycleNumber !== 1) await rejected(commitWorkout(peer, attempt), "key mismatch");
    check((await listWorkoutKeys(db, "cycles")).some(([id]) => id === "cut"), "enumeration");
    check((await read("cycles", ["cut", 1])).text === "cut", "independent recovery");
    check(await read("sources", "raw") === original, "source recovery");
    await raw("cycles", s => { s.delete(["bulk", 3]); s.put(old); });
  }
  await raw("cycles", s => s.add(cycle("bulk", 6)));
  await rejected(commitWorkout(db, batch), "occupied new key");
  await raw("cycles", s => s.delete(["bulk", 6]));
  const current = base.wrapper.state.progressByPlan.bulk.cycles[5];
  const both = structuredClone(next);
  both.state.progressByPlan.cut.cycles[1].text = "new";
  const cut = base.wrapper.state.progressByPlan.cut.cycles[1];
  await raw("cycles", s => s.put({ ...cut, opaque: null }));
  await rejected(commitWorkout(db, prepareWorkoutWrite(base, both)), "second previous record differs");
  check((await read("cycles", ["bulk", 5])).completedAt === null &&
    await readWorkoutRecord(peer, "cycles", ["bulk", 6]) === null, "partial batch escaped");
  await raw("cycles", s => s.put(cut));
  await raw("cycles", s => s.put({ ...current, text: "foreign" }));
  await rejected(commitWorkout(db, batch), "previous changed record");
  check((await read("cycles", ["bulk", 5])).text === "foreign", "foreign contents overwritten");
  await raw("cycles", s => s.put(current));

  // Intercept only in this isolated page. Abort after every write request succeeded.
  const events = [];
  const prototype = IDBObjectStore.prototype;
  const put = prototype.put;
  const add = prototype.add;
  let abort = true;
  for (const method of ["add", "put"]) {
    const native = prototype[method];
    prototype[method] = function (value, ...args) {
      const request = native.call(this, value, ...args);
      request.addEventListener("success", () => {
        events.push([this.name, method, request.result]);
        if (this.name === "meta" && abort) this.transaction.abort();
      });
      return request;
    };
  }
  try {
    check(await rejected(commitWorkout(db, batch), "forced abort") === "AbortError", "abort reason");
    check(events.length === 3 && (await read("meta", "root")).revision === 3 &&
      (await read("cycles", ["bulk", 5])).completedAt === null &&
      await readWorkoutRecord(peer, "cycles", ["bulk", 6]) === null, "rollback");
    abort = false;
    await commitWorkout(peer, batch);
  } finally {
    prototype.put = put;
    prototype.add = add;
  }
  db.close();
  peer.close();
  const reopened = await openWorkoutDatabase(name);
  const saved = await readWorkout(reopened);
  check(saved.root.revision === 4 && saved.root.lastWriteId === batch.next.root.lastWriteId, "reopen");
  const finished = structuredClone(saved.wrapper);
  finished.state.progressByPlan.cut.cycles[1].completedAt = "original";
  await commitWorkout(reopened, prepareWorkoutWrite(saved, finished));
  await commitWorkout(reopened, edit(await readWorkout(reopened), "cut", "corrected"));
  const corrected = await readWorkout(reopened);
  check(corrected.wrapper.state.progressByPlan.cut.cycles[1].text === "corrected", "completed current edit");
  const rollover = structuredClone(corrected.wrapper);
  const plan = rollover.state.progressByPlan.cut;
  plan.cycles[1].text = "final correction";
  plan.cycles[2] = cycle("cut", 2);
  plan.currentCycleNumber = 2;
  await commitWorkout(reopened, prepareWorkoutWrite(corrected, rollover));
  const rolled = await readWorkout(reopened);
  check(rolled.root.revision === 7, "one revision per correction batch");
  check((await readWorkoutRecord(reopened, "sources", "raw")).value === original, "source changed");
  reopened.close();
  await new Promise((resolve, reject) => {
    const upgrade = indexedDB.open(name, 2);
    upgrade.onsuccess = () => { upgrade.result.close(); resolve(); };
    upgrade.onerror = () => reject(upgrade.error);
  });
  check(await rejected(openWorkoutDatabase(name), "future schema") === "VersionError", "downgrade");
  return { winners, events, saved: saved.wrapper, rolled: rolled.wrapper };
}

test("native IndexedDB: both winner orders, authority, recovery, rollback and reopen", { timeout: 45000 }, async t => {
  assert.ok(chrome, "Chrome or Chromium required for native IndexedDB coverage");
  const profile = await mkdtemp(join(tmpdir(), "workout-idb-"));
  const files = new Map();
  for (const path of ["/storage/workoutDatabase.js", "/storage/workoutFormat.js",
    "/storage/appStateMigration.js", "/state/appInitialState.js"]) {
    files.set(path, await readFile(new URL("../src" + path, import.meta.url)));
  }
  const report = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    if (req.url === "/" && req.method === "GET") {
      res.setHeader("Content-Type", "text/html");
      res.end(`<script type="module">
        const send = data => fetch("/report", { method: "POST", body: JSON.stringify(data) });
        (${exercise.toString()})().then(send, e => send({ error: e.stack || String(e) }));
      </script>`);
    } else if (files.has(req.url)) {
      res.setHeader("Content-Type", "text/javascript");
      res.end(files.get(req.url));
    } else if (req.url === "/report" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.end();
      report.resolve(body);
    } else res.writeHead(404).end();
  });
  let child;
  t.after(async () => {
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      child.kill();
      await once(child, "exit");
    }
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  child = spawn(chrome, ["--headless=new", "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + profile, "http://127.0.0.1:" + server.address().port]);
  let log = "";
  child.stderr.on("data", data => { log = (log + data).slice(-1200); });
  child.on("error", report.reject);
  child.on("exit", () => report.reject(Error(log)));
  const actual = JSON.parse(await report.promise);
  assert.ifError(actual.error);
  const cycle = (planId, cycleNumber, completedAt, extra = {}) => ({
    planId, cycleNumber, currentDayId: "day", startedAt: null, completedAt, dayLogs: {},
    opaque: { future: ["", 0, null, " 00 ", "\ud800"] }, ...extra,
  });
  const expected = { version: 2, state: { selectedPlanId: "bulk", progressByPlan: {
    bulk: { currentCycleNumber: 5, cycles: { 1: cycle("bulk", 1, "old"), 5: cycle("bulk", 5, null, { text: "bulk" }) } },
    cut: { currentCycleNumber: 1, cycles: { 1: cycle("cut", 1, null) } },
  } } };
  assert.deepEqual(actual.winners[0], expected);
  expected.state.progressByPlan.cut.cycles[1].text = "cut";
  assert.deepEqual(actual.winners[1], expected);
  const bulk = expected.state.progressByPlan.bulk;
  bulk.currentCycleNumber = 6;
  bulk.cycles[5] = cycle("bulk", 5, "done", { text: "bulk", final: "0" });
  bulk.cycles[6] = cycle("bulk", 6, null);
  assert.deepEqual(actual.saved, expected);
  expected.state.progressByPlan.cut = { currentCycleNumber: 2, cycles: {
    1: cycle("cut", 1, "original", { text: "final correction" }), 2: cycle("cut", 2, null),
  } };
  assert.deepEqual(actual.rolled, expected);
  const writes = [["cycles", "put", ["bulk", 5]], ["cycles", "add", ["bulk", 6]], ["meta", "put", "root"]];
  assert.deepEqual(actual.events, [...writes, ...writes]);
});
