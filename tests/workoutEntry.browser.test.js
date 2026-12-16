import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { startWorkoutBrowser } from "./workoutBrowser.js";

const v1 = "training-app:v1:app-state";
const v2 = "training-app:v2:app-state";
const marker = "training-app:v2:reset-pending";
const copy = "training-app:v2:recovery:one";
const prefs = { "training-app:v1:safety-acknowledged": "true", "training-app:v1:locale": "en", unrelated: "keep" };
const dbName = "cycle-coach-workouts";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const transfer = "Transfer this history";
const fresh = "Start empty and keep originals";
const reset = "Reset training progress";
const erase = "Permanently reset both plans";
const saved = "Saved in this browser";
const changed = "The records changed or could not be verified";
const rejected = "Reset could not be verified";
const start = "Start Cycle 1";

// Hand-authored oracle, independent of the app's reader, reducer and split/join.
function history(version) {
  const progressByPlan = {};
  for (const planId of ["bulk-pro", "cut-pro"]) {
    const archived = {
      planId, cycleNumber: 2, startedAt: "old", completedAt: "closed", currentDayId: "d1",
      methodBindings: { version: 1, exercises: { lift: { definitionId: planId + "/lift", revision: 99, dayId: "d1", setCount: 3 } } },
      dayLogs: { d1: { dayId: "d1", finishedAt: "then", mainExerciseLogs: {
        lift: { exerciseId: "lift", closedAt: null, sets: [
          { setIndex: 3, isDone: false, weight: " 12,0 ", reps: "", rir: "0", methodLog: {
            choice: "record", phases: { extra: { execution: "partial", reps: "0", opaque: [null, 0, ""] } },
          } },
        ] },
      }, coreBlockLog: { coreBlockId: "a", closedAt: null, coreExerciseLogs: {
        plank: { coreExerciseId: "plank", closedAt: null,
          sets: [{ setIndex: 1, load: "", reps: "00", time: "0", rir: "", isDone: true }] },
      } } } },
    };
    progressByPlan[planId] = { currentCycleNumber: 7, extra: null, cycles: {
      2: archived, 7: { planId, cycleNumber: 7, dayLogs: {}, currentDayId: "d1", startedAt: "recent", completedAt: null },
    } };
  }
  return { version, note: "version " + version, state: { selectedPlanId: "cut-pro", progressByPlan, extra: false } };
}
const raw = version => " \n" + JSON.stringify(history(version)) + "\r\n";
const legacy = { [v1]: raw(1), [v2]: raw(2), [copy]: "\ud800\r\n" };
const empty = { version: 2, state: { selectedPlanId: null, progressByPlan: {} } };

function verifyHistory(data, version) {
  const expected = { ...history(version), version: 2 };
  const cycles = [];
  for (const plan of Object.values(expected.state.progressByPlan)) {
    cycles.push(plan.cycles[2], plan.cycles[7]);
    plan.cycles = [2, 7];
  }
  assert.deepEqual(data.root.header, expected);
  assert.deepEqual(data.cycles, cycles);
}

function verifyReset(before, after, local) {
  assert.deepEqual(after, {
    root: { ...before.root, header: empty, generation: before.root.generation + 1,
      revision: before.root.revision + 1, lastWriteId: after.root.lastWriteId },
    cycles: [], sources: {}, local,
  });
  assert.ok(after.root.lastWriteId && after.root.lastWriteId !== before.root.lastWriteId);
}

// CDP injects this only in disposable contexts. The app loads its actual HTML,
// StrictMode entry and routes, with no Vite source transforms for testing.
function probe(name, seed, flags) {
  const p = window.probe = { ...flags, writes: [], forbidden: [], opens: 0 };
  p.seed = localStorage.setItem.bind(localStorage);
  if (!sessionStorage.seeded) {
    for (const [key, raw] of Object.entries(seed)) p.seed(key, raw);
    sessionStorage.seeded = "yes";
  }
  for (const method of ["setItem", "removeItem", "clear", "getItem"]) {
    const original = Storage.prototype[method];
    Storage.prototype[method] = function(key) {
      if (this === localStorage) {
        if (method === "getItem") {
          if (key === p.denyKey) throw Error("Injected read failure");
        } else if (method === "clear" || /:app-state|:reset-pending|:recovery:/.test(key)) {
          p.forbidden.push([method, key]);
        }
      }
      return original.apply(this, arguments);
    };
  }
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = function(...args) {
    if (args[0] === name) p.opens++;
    if (p.denyOpen) throw Error("Injected open failure");
    return open(...args);
  };
  p.transaction = (mode, work) => new Promise((resolve, reject) => {
    const request = open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(["meta", "cycles", "sources"], mode);
      const result = work(tx.objectStore("meta"), tx.objectStore("cycles"), tx.objectStore("sources"));
      tx.oncomplete = () => resolve(result?.());
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
  p.read = () => p.transaction("readonly", (meta, cycles, sources) => {
    const root = meta.get("root"), all = cycles.getAll(), keys = sources.getAllKeys(), values = sources.getAll();
    return () => ({ root: root.result ?? null, cycles: all.result, local: { ...localStorage },
      sources: Object.fromEntries(keys.result.map((key, i) => [key, values.result[i]])) });
  });
  p.click = text => {
    const control = [...document.querySelectorAll("button,a")].find(b => b.textContent.trim() === text);
    if (!control || control.disabled) throw Error("Missing control " + text);
    control.click();
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function(value, key) {
    if (this.name !== "meta" || key !== "root") return put.apply(this, arguments);
    const stage = value.phase === "prepared" ? "prepare" : value.generation > 1 ? "reset" :
      value.revision === 2 ? (p.writes.includes("prepare") ? "activate" : "save") : "first";
    const tx = this.transaction;
    p.writes.push(stage);
    if (p.quota === stage) throw new DOMException("Injected quota", "QuotaExceededError");
    const request = put.apply(this, arguments);
    request.addEventListener("success", () => {
      if (p.abort === stage) return tx.abort();
      if (p.drift === stage) p.seed("training-app:v1:app-state", "changed");
      if (p.lose === stage) {
        const abort = tx.onabort;
        tx.oncomplete = () => { p.lost = stage; abort(); };
      }
      if (p.stopAfter === stage) {
        const finish = tx.oncomplete;
        tx.oncomplete = () => {
          IDBDatabase.prototype.transaction = () => { throw Error("Interrupted after commit"); };
          finish();
        };
      }
      const hold = () => {
        if (p.hold === stage) {
          p.waiting = stage;
          this.count().onsuccess = hold;
        }
      };
      hold();
    });
    return request;
  };
}

test("normal app entry, native transition and IDB-only reset", { timeout: 240000 }, async t => {
  const profile = await mkdtemp(join(tmpdir(), "cycle-coach-entry-"));
  let browser, server;
  try {
    server = await createServer({ cacheDir: join(profile, "cache"),
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
    await server.listen();
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    browser = await startWorkoutBrowser(profile);

    function scenario(label, work) {
      return t.test(label, async () => {
        const { browserContextId } = await browser.send("Target.createBrowserContext");
        const pages = [];
        async function page(seed = {}, path = "/", flags = {}) {
          const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId });
          const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
          const call = (method, params) => browser.send(method, params, sessionId);
          await call("Page.enable");
          await call("Runtime.enable");
          await call("Log.enable");
          const run = async expression => {
            const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
            if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
            return result.result.value;
          };
          const wait = async expression => {
            for (let i = 0; i < 360; i++) {
              try { if (await run("Boolean(" + expression + ")")) return; }
              catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
              await pause(50);
            }
            throw Error(expression + " timed out: " + await run("document.body.innerText") + JSON.stringify(browser.exceptions));
          };
          const see = text => wait("document.body?.innerText.includes(" + JSON.stringify(text) + ")");
          const click = async text => {
            await see(text);
            await run("probe.click(" + JSON.stringify(text) + ")");
          };
          await call("Page.addScriptToEvaluateOnNewDocument", {
            source: "(" + probe.toString() + ")(..." + JSON.stringify([dbName, seed, flags]) + ")",
          });
          const go = path => call("Page.navigate", { url: origin + path });
          await go(path);
          await wait("document.querySelector('main') && !document.body.innerText.includes('Checking local progress…')");
          const tab = { run, wait, see, click, go, call, read: () => run("probe.read()"),
            text: () => run("document.body.innerText"), close: async () => {
              assert.deepEqual(await run("probe.forbidden"), []);
              pages.splice(pages.indexOf(tab), 1);
              await browser.send("Target.closeTarget", { targetId });
            } };
          pages.push(tab);
          return tab;
        }
        try {
          await work(page, browserContextId);
          for (const tab of pages) assert.deepEqual(await tab.run("probe.forbidden"), []);
        } finally {
          await browser.send("Target.disposeBrowserContext", { browserContextId });
        }
      });
    }

    for (const incomplete of [true, false]) {
      for (const divergent of [true, false]) {
        const label = (incomplete ? "unreadable V2" : "complete inventory") +
          (divergent ? ", changed V1 requires explicit adoption" : ", matching readable sources allow active IDB");
        await scenario(label, async page => {
          const a = await page(legacy);
          await a.click(transfer);
          await a.see(saved);
          if (divergent) await a.run("probe.seed('" + v1 + "','changed')");
          const before = await a.read();
          assert.deepEqual(before.sources, legacy);
          const b = await page({}, "/", incomplete ? { denyKey: v2 } : {});
          const body = await b.text();
          assert.equal(body.includes("Some previous-version records could not be checked"), incomplete);
          assert.equal(body.includes("Use verified database progress"), divergent, body);
          assert.equal(body.includes(saved), !divergent);
          assert.equal((body.match(/Export original record/g) ?? []).length, 3);
          assert.match(body, /Export captured V1/);
          if (divergent) {
            assert.match(body, /Export verified database progress/);
            await b.click("Use verified database progress");
            await b.see(saved);
          }
          assert.deepEqual(await b.read(), before);
          assert.deepEqual(await b.run("probe.writes"), []);
        });
      }
    }

    await scenario("StrictMode fresh deep link has no mount save, late first V1 preserves accepted memory", async page => {
      const p = await page(prefs, "/plan/bulk-pro");
      await p.see(start);
      assert.equal(await p.run("probe.opens"), 1);
      assert.equal((await p.read()).root, null);
      await p.run("probe.seed('" + v1 + "'," + JSON.stringify(raw(1)) + ")");
      await p.click(start);
      await p.see("Training is paused");
      await p.see("Export this tab’s changes");
      assert.equal((await p.read()).root, null);
      assert.deepEqual(await p.run("probe.writes"), []);
    });

    for (const version of [1, 2]) {
      await scenario("V" + version + " only, explicit consent, independent sparse Main/Core/method history, reload", async page => {
        const sources = { [version === 1 ? v1 : v2]: raw(version) };
        const p = await page(sources, "/plan/bulk-pro");
        assert.match(await p.text(), new RegExp("Transfer from V" + version));
        assert.match(await p.text(), /Saved cycles 2 · Current cycle 7/);
        assert.equal((await p.read()).root, null);
        await p.click("Cancel");
        await p.see("Review cancelled");
        await p.click("Try again");
        await p.click(transfer);
        await p.see(saved);
        assert.equal(await p.run("location.pathname"), "/plan/bulk-pro");
        const data = await p.read();
        assert.deepEqual(data.sources, sources);
        assert.deepEqual(data.local, sources);
        assert.equal(data.root.phase, "active");
        assert.equal(data.root.revision, 2);
        verifyHistory(data, version);
        assert.deepEqual(await p.run("probe.writes"), ["prepare", "activate"]);
        const b = await page();
        await b.see(saved);
        assert.deepEqual(await b.read(), data);
      });
    }

    async function download(p, browserContextId, label, file, expected) {
      await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: profile, browserContextId });
      await p.click(label);
      const path = join(profile, "cycle-coach-" + file + ".json");
      for (let i = 0; i < 80; i++) {
        const bytes = await readFile(path).catch(() => null);
        if (bytes) {
          assert.deepEqual(bytes, expected);
          return;
        }
        await pause(50);
      }
      assert.fail("No download: " + file);
    }

    await scenario("V2 precedence, exact originals and bytes, atomic reset, disappearance never reimports", async (page, id) => {
      const local = { ...prefs, ...legacy };
      const p = await page(local);
      await p.call("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: true });
      assert.match(await p.text(), /Transfer from V2/);
      assert.match(await p.text(), /close older tabs and verify an external backup/);
      assert.equal(await p.run("document.documentElement.scrollWidth <= 320"), true);
      await p.click(transfer);
      await p.see(saved);
      const before = await p.read();
      verifyHistory(before, 2);
      assert.deepEqual(before.sources, legacy);
      assert.deepEqual(before.local, local);
      await download(p, id, "Export original record 1", "original-1", Buffer.from(raw(1)));
      await download(p, id, "Export original record 2", "original-2", Buffer.from(raw(2)));
      await download(p, id, "Export original record 3", "original-3", Buffer.from("\ufeff" + legacy[copy], "utf16le"));
      await p.click(reset);
      await p.see(erase);
      assert.match(await p.text(), /Previous-version records may remain/);
      await p.click("Cancel");
      await p.see(saved);
      assert.deepEqual(await p.read(), before);
      await p.click(reset);
      await p.click("Look for readable records");
      await p.see("Export readable fragments");
      await p.click(erase);
      await p.see("Training progress reset");
      assert.doesNotMatch(await p.text(), /Export original record|Export readable fragments|Continue training/);
      assert.match(await p.text(), /Export captured V2/);
      const after = await p.read();
      verifyReset(before, after, local);
      const b = await page();
      await b.see(saved);
      assert.deepEqual(await b.read(), after);
      await p.close();
      // Test-only external loss, never an application fallback.
      await b.run("new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase('" + dbName +
        "'); r.onerror=()=>reject(r.error); r.onsuccess=()=>resolve(true)})");
      const c = await page();
      await c.see(transfer);
      assert.match(await c.text(), /may predate later workouts or a reset/);
      assert.equal((await c.read()).root, null);
    });

    for (const [label, value] of [
      ["invalid", "{"], ["empty", ""], ["future", raw(3)], ["duplicate", raw(2).replace("{", '{"version":2,')],
      ["numeric loss", raw(2).replace("{", '{"x":1.0000000000000001,')],
      ["underflow", raw(2).replace("{", '{"x":1e-400,')],
    ]) {
      await scenario(label + " V2 excludes valid V1, separate empty-start consent retains both", async (page, id) => {
        const sources = { [v1]: raw(1), [v2]: value };
        const p = await page(sources);
        assert.match(await p.text(), /V2 record cannot be safely transferred/);
        assert.doesNotMatch(await p.text(), /Transfer this history|Restore older progress/);
        assert.equal((await p.read()).root, null);
        if (value === "") await download(p, id, "Export captured V2 record 1", "captured-v2-1", Buffer.alloc(0));
        await p.click(fresh);
        await p.see(saved);
        const data = await p.read();
        assert.deepEqual(data.sources, sources);
        assert.deepEqual(data.local, sources);
        assert.deepEqual(data.root.header, empty);
        assert.deepEqual(data.cycles, []);
      });
    }

    for (const sources of [{ [copy]: "backup" }, { ...legacy, [marker]: "pending" }]) {
      await scenario("review only or explicit empty start, preserve " + Object.keys(sources).at(-1), async page => {
        const p = await page(sources);
        assert.doesNotMatch(await p.text(), /Transfer this history|Complete progress reset/);
        await p.click(fresh);
        await p.see(saved);
        const before = await p.read();
        assert.deepEqual(before.sources, sources);
        assert.deepEqual(before.root.header, empty);
        await p.click(reset);
        await p.click(erase);
        await p.see("Training progress reset");
        verifyReset(before, await p.read(), sources);
      });
    }

    await scenario("partial inventory blocks both choices, retry retains distinct captures", async page => {
      const p = await page(legacy, "/", { denyKey: v2 });
      assert.match(await p.text(), /Could not check all older records/);
      assert.doesNotMatch(await p.text(), /Transfer this history|Start empty/);
      assert.match(await p.text(), /Export captured V1/);
      await p.run("probe.seed('" + v1 + "','second'); probe.denyKey=null");
      await p.click("Try again");
      await p.see(transfer);
      assert.equal((await p.text()).match(/Export captured V1/g).length, 2);
      assert.equal((await p.read()).root, null);
    });

    await scenario("denied database, orphan source, unsupported schema, public routes and no writable fallback", async page => {
      const p = await page(legacy, "/privacy", { denyOpen: true });
      await p.see("Could not open progress");
      assert.match(await p.text(), /no Cycle Coach account or cloud backup/);
      const b = await page();
      await b.run("probe.transaction('readwrite',(_,__,s)=>{s.add('orphan','raw')})");
      const orphan = await page();
      await orphan.see("Could not open progress");
      assert.doesNotMatch(await orphan.text(), /Transfer this history|Start empty/);
      await b.run("new Promise((resolve,reject)=>{const r=indexedDB.open('" + dbName +
        "',2);r.onsuccess=()=>{r.result.close(); resolve(true)};r.onerror=()=>reject(r.error)})");
      const future = await page();
      await future.see("Could not open progress");
      await future.click("Look for readable records");
      await future.see("Export original record 1");
      assert.deepEqual((await future.read()).sources, { raw: "orphan" });
    });

    await scenario("concurrent empty-store preparation and activation, stale and changed source checks", async page => {
      const a = await page(legacy);
      const b = await page();
      await a.run("probe.hold='prepare'");
      await a.click(transfer);
      await a.wait("probe.waiting");
      await b.click(transfer);
      await a.run("probe.hold=null");
      await a.see(saved);
      await b.see(changed);
      assert.deepEqual(await b.run("probe.writes"), []);
      const actual = await b.read();
      verifyHistory(actual, 2);
      assert.equal(actual.root.revision, 2);
      await b.click("Try again");
      await b.see(saved);
      assert.deepEqual(await b.read(), actual);
    });

    await scenario("same-document legacy change invalidates initial consent before preparation", async page => {
      const p = await page(legacy);
      await p.run("probe.seed('" + copy + "','other')");
      await p.click(transfer);
      await p.see(changed);
      assert.equal((await p.read()).root, null);
      assert.equal((await p.text()).match(/captured recovery copy/g).length, 2);
    });

    for (const stage of ["prepare", "activate"]) {
      await scenario(stage + " drift prevents adoption, offers originals separately", async page => {
        const p = await page(legacy, "/", { drift: stage });
        await p.click(transfer);
        await p.see(stage === "prepare" ? changed : "Use verified database progress");
        const data = await p.read();
        assert.deepEqual(data.sources, legacy);
        assert.equal(data.root.phase, stage === "prepare" ? "prepared" : "active");
        assert.match(await p.text(), /Export original record/);
        const b = await page();
        if (stage === "prepare") {
          await b.see(changed);
          assert.doesNotMatch(await b.text(), /Transfer this history|Start empty/);
        } else {
          await b.see("Export verified database progress");
          await b.click("Use verified database progress");
          await b.see(saved);
        }
        assert.deepEqual(await b.read(), data);
      });

      for (const fault of ["abort", "stopAfter", "lose"]) {
        await scenario(stage + " injected " + fault + ", verify outcome on fresh read", async page => {
          const p = await page(legacy, "/", { [fault]: stage });
          await p.click(transfer);
          await p.see(fault === "lose" ? saved : changed);
          if (fault === "lose") assert.equal(await p.run("probe.lost"), stage);
          const b = await page();
          const data = await b.read();
          if (fault === "abort" && stage === "prepare") {
            assert.equal(data.root, null);
            assert.deepEqual(data.sources, {});
            assert.deepEqual(data.cycles, []);
            await b.click(transfer);
          } else if (data.root.phase === "prepared") {
            await b.see("Review the interrupted transfer");
            const c = await page();
            await b.click(transfer);
            await c.click(transfer);
            await c.see(changed);
            assert.deepEqual(await c.run("probe.writes"), []);
            assert.equal((await b.read()).root.installationId, data.root.installationId);
          }
          await b.see(saved);
          const actual = await b.read();
          assert.equal(actual.root.revision, 2);
          assert.deepEqual(actual.sources, legacy);
          verifyHistory(actual, 2);
        });
      }
    }

    await scenario("injected quota after cycle and original requests, complete rollback", async page => {
      const p = await page(legacy, "/", { quota: "prepare" });
      await p.click(transfer);
      await p.see(changed);
      assert.deepEqual(await p.read(), { root: null, cycles: [], sources: {}, local: legacy });
    });

    async function started(page) {
      const p = await page(prefs, "/plan/bulk-pro");
      await p.click(start);
      await p.see(saved);
      const a = await page();
      await a.see(saved);
      return a;
    }

    for (const winner of ["save", "reset"]) {
      await scenario("competing reset and save from the old generation, " + winner + " wins", async page => {
        const a = await started(page);
        const before = await a.read();
        const b = await page({}, "/plan/cut-pro");
        await b.see(start);
        await a.click(reset);
        await a.see(erase);
        const first = winner === "save" ? b : a;
        await first.run("probe.hold='" + (first === a ? "reset" : "save") + "'");
        await first.click(first === a ? erase : start);
        await first.wait("probe.waiting");
        if (first === a) await b.click(start);
        else await a.click(erase);
        await first.run("probe.hold=null");
        if (first === a) {
          await a.see("Training progress reset");
          await b.see("Export this tab’s changes");
          verifyReset(before, await a.read(), prefs);
        } else {
          await b.see(saved);
          await a.see(rejected);
          const data = await a.read();
          assert.equal(data.root.generation, 1);
          assert.equal(data.root.revision, 2);
          assert.deepEqual(data.cycles.map(c => c.planId), ["bulk-pro", "cut-pro"]);
        }
      });
    }

    await scenario("two simultaneous resets allow one new generation, then a second fresh consent", async page => {
      const a = await started(page);
      const b = await page();
      const before = await a.read();
      await a.click(reset);
      await b.click(reset);
      await a.run("probe.hold='reset'");
      await a.click(erase);
      await a.wait("probe.waiting");
      await b.click(erase);
      await a.run("probe.hold=null");
      await a.see("Training progress reset");
      await b.see(rejected);
      const after = await a.read();
      verifyReset(before, after, prefs);
      assert.deepEqual(await b.run("probe.writes"), []);
      await a.click(reset);
      await a.click(erase);
      await a.see("Training progress reset");
      verifyReset(after, await a.read(), prefs);
    });

    for (const fault of ["abort", "lose", "stopAfter"]) {
      await scenario("reset " + fault + " with legacy, exact authority and fresh verification", async page => {
        const p = await page(legacy, "/", { [fault]: "reset" });
        await p.click(transfer);
        await p.see(saved);
        const before = await p.read();
        await p.click(reset);
        await p.click(erase);
        await p.see(fault === "lose" ? "Training progress reset" : rejected);
        if (fault === "lose") assert.equal(await p.run("probe.lost"), "reset");
        const b = await page();
        await b.see(saved);
        if (fault === "abort") assert.deepEqual(await b.read(), before);
        else verifyReset(before, await b.read(), legacy);
      });
    }

    for (const change of ["s.put('altered','" + copy + "')", "s.add('new','unexpected')", "s.delete('" + v1 + "')"]) {
      await scenario("reset consent binds IDB sources even at identical revision: " + change, async page => {
        const p = await page(legacy);
        await p.click(transfer);
        await p.click(reset);
        await p.see(erase);
        await p.run("probe.transaction('readwrite',(_,__,s)=>{" + change + "})");
        const data = await p.read();
        await p.click(erase);
        await p.see(rejected);
        assert.deepEqual(await p.read(), data);
        assert.deepEqual(await p.run("probe.writes"), ["prepare", "activate"]);
      });
    }

    await scenario("active authority with unreadable older data, exact preservation and separate on-demand capture", async page => {
      const p = await started(page);
      const local = { ...legacy, ...prefs, [marker]: "interrupted" };
      await p.run("for(const [k,v] of Object.entries(" + JSON.stringify(local) + ")) probe.seed(k,v)");
      await p.click("Check for previous-version records");
      await p.see("Export previous reset marker");
      const b = await page({}, "/", { denyKey: v1 });
      await b.see(saved);
      await b.click(reset);
      await b.see("Some previous-version records could not be checked");
      await b.click(erase);
      await b.see("Training progress reset");
      assert.deepEqual((await b.read()).local, local);
      const c = await page();
      await c.see(saved);
      assert.deepEqual((await c.read()).root.header, empty);
    });

    await scenario("EN/SR 320px reset scope, public information and complete site-data instructions", async page => {
      const p = await started(page);
      await p.call("Emulation.setDeviceMetricsOverride", { width: 320, height: 690, deviceScaleFactor: 1, mobile: true });
      for (const sr of [false, true]) {
        if (sr) {
          await p.run("const language=document.querySelector('select'); language.value='sr-Latn'; " +
            "language.dispatchEvent(new Event('change',{bubbles:true}))");
        }
        await p.click(sr ? "Obriši napredak treninga" : reset);
        await p.see(sr ? "Trajno obriši napredak za oba plana" : erase);
        await p.run("document.querySelector('summary').click()");
        const check = async tab => {
          const body = await tab.text();
          for (const term of sr ? ["Bulk Pro i Cut Pro", "IndexedDB", "prethodnih verzija", "potvrdu bezbednosnog",
            "profilu pregledača", "obriši njegove podatke", "Preuzeti fajlovi", "imejlovi", "uređaji"] :
            ["Bulk Pro and Cut Pro", "IndexedDB", "Previous-version records", "safety acknowledgement",
              "browser profile", "delete its site data", "Downloads", "emails", "devices"]) assert.ok(body.includes(term), term);
          assert.equal(await tab.run("document.documentElement.scrollWidth <= 320"), true);
        };
        await check(p);
        assert.ok((await p.text()).includes(origin));
        for (const path of ["/privacy", "/preview-terms"]) {
          const tab = await page({}, path);
          await tab.call("Emulation.setDeviceMetricsOverride", { width: 320, height: 690, deviceScaleFactor: 1, mobile: true });
          await tab.see(sr ? "rezervne kopije u oblaku" : "no Cycle Coach account or cloud backup");
          await check(tab);
          await tab.close();
        }
        await p.click(sr ? "Otkaži" : "Cancel");
        await p.see(sr ? "Sačuvano u ovom pregledaču" : saved);
      }
    });
    await scenario("simultaneous first saves retain exactly one installation", async page => {
      const a = await page(prefs, "/plan/bulk-pro", { hold: "first" });
      const b = await page({}, "/plan/cut-pro");
      await a.click(start);
      await a.wait("probe.waiting");
      await b.click(start);
      await b.see("Saving…");
      await a.run("probe.hold=null");
      await a.see(saved);
      await b.see("Export this tab’s changes");
      const result = await a.read();
      assert.equal(result.root.revision, 1);
      assert.deepEqual(result.cycles.map(c => c.planId), ["bulk-pro"]);
      assert.deepEqual(await b.run("probe.writes"), []);
    });

    await scenario("V1 appearing during first transaction pauses adoption with separate exports", async page => {
      const p = await page(prefs, "/plan/bulk-pro", { drift: "first" });
      await p.click(start);
      await p.see("Saved progress may have changed");
      assert.match(await p.text(), /Export captured V1/);
      assert.match(await p.text(), /Export last verified save/);
      assert.equal((await p.read()).root.revision, 1);
    });

    await scenario("deep Day route runs no initialization before consent, then updates only its current cycle", async page => {
      const p = await page(legacy, "/plan/bulk-pro/day/d1");
      assert.equal(await p.run("location.pathname"), "/plan/bulk-pro/day/d1");
      assert.doesNotMatch(await p.text(), /Finish day/);
      assert.deepEqual(await p.run("probe.writes"), []);
      await p.click(transfer);
      await p.wait("probe.writes.length === 3");
      await p.see(saved);
      const actual = await p.read();
      assert.equal(actual.root.revision, 3);
      assert.ok(actual.cycles[1].dayLogs.d1);
      const expected = history(2).state.progressByPlan;
      assert.deepEqual(actual.cycles[0], expected["bulk-pro"].cycles[2]);
      assert.deepEqual(actual.cycles.slice(2), Object.values(expected["cut-pro"].cycles));
      assert.deepEqual(actual.sources, legacy);
    });

    for (const change of ["identity", "original", "cycle"]) {
      await scenario("interrupted preparation rejects changed " + change + " before activation and on retry", async page => {
        const a = await page(legacy, "/", { abort: "activate" });
        await a.click(transfer);
        await a.see(changed);
        const b = await page();
        await b.see("Review the interrupted transfer");
        const mutate = change === "identity" ?
          "const r=m.get('root'); r.onsuccess=()=>m.put({...r.result,lastWriteId:'foreign'},'root')" :
          change === "original" ? "s.put('changed','" + copy + "')" :
            "const r=c.get(['bulk-pro',2]); r.onsuccess=()=>c.put({...r.result,extra:'new'})";
        await a.run("probe.transaction('readwrite',(m,c,s)=>{" + mutate + "})");
        const before = await a.read();
        await b.click(transfer);
        await b.see(changed);
        await b.click("Try again");
        await b.see(change === "cycle" ? changed : "Could not open progress");
        assert.deepEqual(await b.read(), before);
        assert.deepEqual(await b.run("probe.writes"), []);
      });
    }

    await scenario("damaged active membership never allows transfer or empty start", async page => {
      const p = await page(legacy);
      await p.click(transfer);
      await p.see(saved);
      await p.run("probe.transaction('readwrite',(_,c)=>{c.delete(['cut-pro',7])})");
      const b = await page({}, "/plan/bulk-pro/day/d1");
      await b.see("Could not open progress");
      assert.doesNotMatch(await b.text(), /Transfer this history|Start empty|Finish day/);
      await b.click("Look for readable records");
      await b.see("Export readable fragments");
      assert.deepEqual(await b.run("probe.writes"), []);
    });

    assert.deepEqual(browser.exceptions, []);
  } finally {
    await browser?.stop();
    await server?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
