import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { Buffer } from "node:buffer";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const harness = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module" src="/tests/workoutProviderFixture.jsx"></script></body></html>`;

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(JSON.stringify(message.params.exceptionDetails));
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") exceptions.push(message.params.entry.text);
    const request = pending.get(message.id);
    if (request) {
      clearTimeout(request.timer); pending.delete(message.id);
      if (message.error) request.reject(Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`Browser command timed out: ${method}`)); }, 15000);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  return { send, exceptions, close: () => ws.close() };
}

test("native IndexedDB workout provider and application routes", { timeout: 180000 }, async t => {
  assert.ok(chrome, "Chrome is required for the IndexedDB provider scenarios");
  const profile = await mkdtemp(join(tmpdir(), "cycle-coach-idb-qa-"));
  let child, browser, server;
  try {
    server = await createServer({ cacheDir: join(profile, "vite-cache"), server: { host: "127.0.0.1", port: 0 },
      optimizeDeps: { noDiscovery: true, include: ["react", "react-dom/client", "react/jsx-dev-runtime", "react/jsx-runtime", "react-router-dom", "motion/react", "lucide-react"] },
      plugins: [{ name: "isolated-workout-test",
        transform(code, id) {
          if (!id.endsWith("/storage/workoutDatabase.js")) return;
          return code.replace("export async function readWorkout(", "async function nativeRead(")
            .replace("export async function commitWorkout(", "async function nativeCommit(") + `
            export async function readWorkout(db) {
              if (window.qa.denyRead) throw Error("Unavailable");
              const result = await nativeRead(db);
              if (window.qa.delay) {
                const delay = window.qa.delay;
                window.qa.delay = null;
                window.qa.waiting = true;
                await delay;
                window.qa.returned = true;
              }
              return result;
            }
            export async function commitWorkout(db, attempt) {
              const result = await nativeCommit(db, attempt).catch(error => {
                if (window.qa.loseAbort) throw Error("Uncertain abort");
                throw error;
              });
              if (window.qa.loseAck) {
                window.qa.loseAck = false;
                throw Error("Lost acknowledgement");
              }
              return result;
            }`;
        },
        configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (!req.url.includes("?db=")) return next();
          res.setHeader("Content-Type", "text/html");
          res.end(await vite.transformIndexHtml(req.url, harness));
        });
      } }] });
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    child = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu",
      "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] });
    const endpoint = await new Promise((resolve, reject) => {
      let output = "";
      const timeout = setTimeout(() => reject(Error(`Chrome did not start: ${output.slice(-1000)}`)), 15000);
      child.stderr.on("data", (chunk) => {
        output += chunk;
        const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
        if (match) { clearTimeout(timeout); resolve(match[1]); }
      });
      child.once("error", (error) => { clearTimeout(timeout); reject(error); });
    });
    browser = await connect(endpoint);
    await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: profile });
    async function page(db, plan = "bulk-pro", path = "/", flags = "") {
      const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
      const call = (method, params) => browser.send(method, params, sessionId);
      await call("Page.enable"); await call("Runtime.enable"); await call("Log.enable");
      async function evaluate(expression) {
        const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
      }
      async function wait(expression) {
        // Cold Vite transforms can take longer while other test files compile.
        for (let index = 0; index < 240; index += 1) {
          try { if (await evaluate(`Boolean(${expression})`)) return; }
          catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
          await pause(50);
        }
        throw Error(`Browser condition timed out: ${expression}; body=${await evaluate("document.body.innerText")}; errors=${JSON.stringify(browser.exceptions)}`);
      }
      const url = `${origin}${path}?db=${db}&plan=${plan}&${flags}`;
      await call("Page.navigate", { url });
      await wait("window.qa?.persistence");
      const status = value => wait(`qa.persistence.saveStatus === '${value}'`);
      const ready = () => status("confirmed");
      const read = () => evaluate("qa.read()");
      const close = () => browser.send("Target.closeTarget", { targetId });
      return { evaluate, wait, status, ready, read, call, close };
    }
    const mainRows = cycle => cycle.dayLogs.d1.mainExerciseLogs["incline-db-press"].sets;
    for (const plan of ["bulk-pro", "cut-pro"]) {
      await t.test(`${plan}: StrictMode, deep link, queued edits, Main/Core/method, Finish and rollover`, async () => {
        const seed = await page(plan, plan);
        await seed.ready();
        assert.equal(await seed.evaluate("qa.opens"), 1);
        assert.equal(await seed.read(), null);
        await seed.evaluate("qa.start()");
        await seed.ready();
        assert.equal((await seed.read()).root.revision, 1);
        await seed.close();

        const day = `/plan/${plan}/day/d1`;
        const p = await page(plan, plan, day, "delay");
        const run = p.evaluate;
        await p.wait("qa.waiting");
        assert.equal(await run(`qa.select("wrong"); qa.isWorkoutBlocked && !qa.state.selectedPlanId &&
          location.pathname === "${day}" && !document.body.innerText.includes("Finish day")`), true);
        assert.deepEqual(await run("qa.writes"), []);
        await run("qa.release()");
        await p.wait("qa.cycle()?.dayLogs.d1");
        await p.ready();
        const initial = await p.read();
        assert.equal(initial.root.revision, 2);
        assert.equal(initial.wrapper.state.selectedPlanId, plan);
        const expected = initial.wrapper.state;
        const first = expected.progressByPlan[plan].cycles[1];
        const rows = mainRows(first);
        await run(`qa.go("${day}/exercise/incline-db-press")`);
        await p.wait(`document.querySelector('[name="set-1-weight"]')`);
        await run(`qa.hold=true; qa.input("2")`);
        await p.wait("qa.active === 1");
        await run(`qa.input("25"); qa.input("25,5");
          document.querySelector('[aria-label="Mark set 1 performed"]').click()`);
        await p.wait("qa.cycle().dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[0].isDone");
        await run(`document.querySelector('[aria-label="Mark set 1 not performed"]').click()`);
        await p.wait("!qa.cycle().dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[0].isDone");
        await run(`qa.edit("UPDATE_EXERCISE_METHOD", "d1", {exerciseId:"incline-db-press", setIndex:3,
          change:{type:"set-metric",phaseId:"extra-reps",field:"reps",value:"0"}});
          qa.edit("UPDATE_EXERCISE_METHOD", "d1", {exerciseId:"incline-db-press", setIndex:3,
          change:{type:"set-execution",phaseId:"extra-reps",execution:"partial"}});
          qa.go("${day}")`);
        rows[0].weight = "25.5";
        if (plan === "bulk-pro") rows[2].methodLog = { choice: "record", phases: {
          "extra-reps": { execution: "partial", reps: "0", restSeconds: "" },
        } };
        await p.wait(`[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Finish day")`);
        await run(`qa.click("Finish day")`);
        await p.wait("document.querySelector('[role=dialog]')?.innerText.includes('Saving')");
        assert.equal(await run("qa.persistence.saveStatus"), "pending");
        assert.equal(await run("JSON.parse(qa.exportCommitted()).state.progressByPlan[qa.planId].cycles[1].dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[0].weight"), "");
        assert.deepEqual(await run("JSON.parse(qa.exportMemory()).state"), expected);
        await run("qa.before = qa.cycle(); qa.hold=false");
        await p.ready();
        assert.equal(await run("qa.before === qa.cycle() && !!document.querySelector('[role=dialog]')"), true);
        assert.deepEqual(await run("[qa.peak,qa.writes]"), [1, [2, 3, 4]]);
        const edited = await p.read();
        assert.deepEqual(edited.wrapper.state, expected);
        await run("qa.select(qa.planId); qa.edit('UPDATE_EXERCISE_SET_FIELD','d1',{exerciseId:'incline-db-press',setIndex:1,field:'weight',value:'25.5'})");
        await p.ready();
        assert.deepEqual(await p.read(), edited);
        await run('qa.hold=true; qa.click("Finish and move on")');
        await p.wait("location.pathname.endsWith('/cycle') && qa.active === 1 && document.body.innerText.includes('Saving')");
        assert.equal(await run("document.body.textContent.includes('1 saved')"), false);
        await run("qa.hold=false");
        await p.ready();
        first.dayLogs.d1.finishedAt = await run("qa.cycle().dayLogs.d1.finishedAt");
        assert.match(first.dayLogs.d1.finishedAt, /^\d{4}-/);
        first.currentDayId = "d2";
        assert.deepEqual((await p.read()).wrapper.state, expected);
        await run(`qa.go("/plan/${plan}/day/d2")`);
        await p.wait("qa.cycle().dayLogs.d2");
        await run(`qa.go("/plan/${plan}/day/d2/core/core-a")`);
        await p.wait("qa.cycle().dayLogs.d2.coreBlockLog");
        await run(`qa.edit("UPDATE_CORE_SET_FIELD","d2",{coreBlockId:"core-a",coreExerciseId:"plank",setIndex:1,field:"time",value:"45"});
          qa.edit("SET_CORE_SET_DONE","d2",{coreBlockId:"core-a",coreExerciseId:"plank",setIndex:1,isDone:true})`);
        await p.ready();
        await run(`for (const dayId of ["d2","d3","d4","d5","d6"]) {
          qa.edit("ENSURE_DAY_LOG", dayId);
          qa.send("FINISH_DAY", {dayId,expectedCycle:qa.cycle(),finishedAt:"2026-12-15T12:00:00Z"});
        }`);
        await p.ready();
        const completed = (await p.read()).wrapper.state.progressByPlan[plan].cycles[1];
        assert.equal(completed.completedAt, "2026-12-15T12:00:00Z");
        const plank = completed.dayLogs.d2.coreBlockLog.coreExerciseLogs.plank.sets[0];
        assert.equal(plank.time, "45");
        assert.equal(plank.isDone, true);
        assert.equal(completed.dayLogs.d4.coreBlockLog, null);
        await run(`qa.go("/plan/${plan}/end-cycle")`);
        await p.wait(`document.body.textContent.includes("Start Cycle 2")`);
        await run(`qa.hold=true; qa.select(null)`);
        await p.wait("qa.active === 1");
        await run(`qa.edit("UPDATE_EXERCISE_SET_FIELD","d1",{exerciseId:"incline-db-press",setIndex:1,field:"weight",value:"30"});
          qa.click("Start Cycle 2")`);
        await p.wait("qa.cycle().cycleNumber === 2");
        await run("qa.hold=false");
        await p.ready();
        mainRows(completed)[0].weight = "30";
        const saved = (await p.read()).wrapper.state;
        assert.deepEqual(saved.progressByPlan[plan].cycles[1], completed);
        assert.equal(saved.progressByPlan[plan].cycles[2].currentDayId, "d1");
        assert.deepEqual(await run("qa.state"), saved);
        assert.equal(await run("qa.peak"), 1);
        assert.equal(await run("localStorage.getItem('training-app:v2:app-state')"), null);
        await p.close();
        const reopened = await page(plan, plan, `/plan/${plan}/cycle`);
        await reopened.ready();
        assert.deepEqual(await reopened.evaluate("qa.state"), saved);
        assert.deepEqual(await reopened.evaluate("qa.writes"), []);
        await reopened.close();
      });
    }
    async function download(p, text, file) {
      await p.evaluate(`qa.click(${JSON.stringify(text)})`);
      const filename = `cycle-coach-${file}.json`;
      for (let i = 0; i < 100; i++) {
        if ((await readdir(profile)).includes(filename)) return readFile(join(profile, filename));
        await pause(50);
      }
      throw Error("Missing download: " + filename);
    }

    await t.test("abort after successful request, editable failure, explicit retry and notification failure", async () => {
      const p = await page("abort");
      await p.ready();
      await p.evaluate("qa.start()");
      await p.ready();
      const before = await p.read();
      await p.evaluate('qa.abort=true; qa.select("cut-pro")');
      await p.status("failed");
      await p.evaluate('qa.select(null)');
      assert.equal(await p.evaluate("qa.isWorkoutBlocked"), false);
      assert.deepEqual(await p.read(), before);
      const confirmed = await download(p, "Export last verified save in this tab (V2)", "confirmed-v2");
      assert.deepEqual(JSON.parse(confirmed), before.wrapper);
      const memory = await download(p, "Export this tab’s changes (save unconfirmed)", "unsaved");
      const expected = { ...before.wrapper.state, selectedPlanId: null };
      assert.deepEqual(JSON.parse(memory).state, expected);
      await p.evaluate('qa.breakNotify=true; qa.click("Try again")');
      await p.ready();
      const after = await p.read();
      assert.deepEqual(after.wrapper.state, expected);
      assert.equal(after.root.revision, 2);
      assert.deepEqual(await p.evaluate("qa.writes"), [1, 2, 2]);
      await p.close();
    });

    await t.test("lost acknowledgement blocks edits, verifies the exact committed attempt and drains newer edits", async () => {
      const p = await page("uncertain");
      await p.ready();
      await p.evaluate('qa.hold=qa.loseAck=true; qa.start()');
      await p.wait("qa.active === 1");
      await p.evaluate('qa.select("cut-pro"); qa.denyRead=true; qa.hold=false');
      await p.status("uncertain");
      await p.evaluate("qa.select(null)");
      assert.equal(await p.evaluate("qa.state.selectedPlanId"), "cut-pro");
      assert.equal(await p.evaluate("qa.isWorkoutBlocked"), true);
      await p.evaluate('qa.denyRead=false; qa.click("Check save again")');
      await p.ready();
      assert.deepEqual(await p.evaluate("qa.writes"), [1, 2]);
      assert.equal((await p.read()).wrapper.state.selectedPlanId, "cut-pro");
      await p.close();
    });

    for (const mismatch of ["identity", "revision", "contents"]) {
      await t.test(`uncertain acknowledgement rejects different ${mismatch}`, async () => {
        const p = await page(mismatch);
        await p.ready();
        await p.evaluate("qa.loseAck=qa.denyRead=true; qa.start()");
        await p.status("uncertain");
        await p.evaluate("qa.denyRead=false");
        const { root, wrapper } = await p.read();
        const store = mismatch === "contents" ? "cycles" : "meta";
        if (mismatch === "identity") root.lastWriteId = "different";
        if (mismatch === "revision") root.revision++;
        const value = store === "cycles" ? { ...wrapper.state.progressByPlan["bulk-pro"].cycles[1], extra: "altered" } : root;
        await p.evaluate(`qa.mutate("${store}", s => s.put(${JSON.stringify(value)}${store === "meta" ? ',"root"' : ""}))`);
        await p.evaluate("qa.retryPersistence()");
        await p.status("conflict");
        assert.equal(await p.evaluate("qa.persistence.dirty"), true);
        await p.close();
      });
    }

    await t.test("two tabs at one revision, stale retry, explicit adoption, obsolete dispatch, lifecycle check", async () => {
      const a = await page("race");
      await a.ready();
      await a.evaluate("qa.start()");
      await a.ready();
      const b = await page("race");
      await b.ready();
      await a.evaluate('qa.hold=qa.breakNotify=true; qa.select("cut-pro")');
      await a.wait("qa.active === 1");
      await b.evaluate("qa.old=qa.dispatch; qa.oldSession=qa.workoutSession; qa.select(null)");
      await b.status("pending");
      await a.evaluate("qa.hold=false");
      await a.ready();
      await b.status("conflict");
      assert.equal(await b.evaluate("JSON.parse(qa.exportMemory()).state.selectedPlanId"), null);
      await b.evaluate('qa.click("Load latest saved progress")');
      assert.equal(await b.evaluate("qa.persistence.dirty"), true);
      await b.evaluate('qa.confirm=true; qa.click("Load latest saved progress")');
      await b.ready();
      assert.equal(await b.evaluate(`qa.old({type:"SELECT_PLAN",payload:{planId:null}});
        qa.workoutSession !== qa.oldSession && qa.state.selectedPlanId === "cut-pro"`), true);
      assert.deepEqual(await b.evaluate("qa.writes"), []);
      await b.evaluate("qa.abort=true; qa.select(null)");
      await b.status("failed");
      await a.evaluate('qa.select("bulk-pro")');
      await a.ready();
      await b.evaluate("qa.retryPersistence()");
      await b.status("conflict");
      assert.equal((await a.read()).root.revision, 3);
      await b.evaluate("qa.retryPersistence()");
      await b.ready();
      await a.evaluate("qa.select(null)");
      await a.ready();
      await b.evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}))');
      await b.status("conflict");
      await a.close();
      await b.close();
    });

    await t.test("blocked open, public access, stale hydration and real version change", async () => {
      const p = await page("blocked", "bulk-pro", "/plan/bulk-pro/day/d1", "blocked");
      await p.wait("qa.persistence.mode === 'blocked'");
      assert.deepEqual(await p.evaluate("qa.start(); qa.writes"), []);
      await p.evaluate('qa.go("/privacy")');
      await p.wait("document.querySelector('h1') && location.pathname === '/privacy'");
      await p.evaluate('qa.click("Try again")');
      await p.ready();
      await p.evaluate("qa.start()");
      await p.ready();
      await p.evaluate(`new Promise((resolve,reject) => {
        const upgrade=indexedDB.open(qa.name, 2);
        upgrade.onsuccess=() => {upgrade.result.close(); resolve(true)};
        upgrade.onerror=() => reject(upgrade.error);
      })`);
      await p.status("conflict");
      await p.evaluate("qa.retryPersistence()");
      await p.wait("qa.persistence.mode === 'blocked'");
      assert.deepEqual(await p.evaluate("qa.select(null); qa.writes"), [1]);
      await p.close();

      const late = await page("obsolete", "bulk-pro", "/", "delay");
      await late.wait("qa.waiting");
      await late.evaluate("qa.mount()");
      await late.ready();
      await late.evaluate("qa.start()");
      await late.ready();
      await late.evaluate("qa.release()");
      await late.wait("qa.returned");
      assert.equal(await late.evaluate("qa.cycle().cycleNumber"), 1);
      assert.deepEqual(await late.evaluate("qa.writes"), [1]);
      await late.close();
    });

    await t.test("120 archived cycles: only current cycles serialized during a 30-edit burst", async () => {
      const seed = await page("history");
      await seed.ready();
      await seed.evaluate("qa.start()");
      await seed.ready();
      await seed.evaluate(`(async () => {
        const { root, wrapper } = structuredClone(await qa.read());
        const first = wrapper.state.progressByPlan[qa.planId].cycles[1];
        const plan = root.header.state.progressByPlan[qa.planId];
        plan.cycles = Array.from({ length: 121 }, (_, i) => i+1);
        plan.currentCycleNumber = 121;
        await qa.mutate("cycles", store => {
          for (const cycleNumber of plan.cycles) {
            if (cycleNumber === 121) store.add({ ...first, cycleNumber });
            else store.put({ ...first, cycleNumber, completedAt: "closed", opaque: "x".repeat(12000) });
          }
        });
        await qa.mutate("meta", store => store.put(root, "root"));
      })()`);
      await seed.close();
      const p = await page("history", "bulk-pro", "/plan/bulk-pro/day/d1");
      await p.wait("qa.cycle()?.cycleNumber === 121");
      await p.wait("qa.cycle()?.dayLogs.d1");
      await p.ready();
      await p.evaluate(`qa.hold=true; qa.fragments=[]; qa.stringify=JSON.stringify;
        JSON.stringify=function(value,...rest) {
          const cycles=value?.state?.progressByPlan?.[qa.planId]?.cycles;
          if (cycles && !Array.isArray(cycles)) qa.fragments.push(Object.keys(cycles));
          return qa.stringify(value,...rest);
        };
        qa.change = value => qa.edit("UPDATE_EXERCISE_SET_FIELD","d1",{
          exerciseId:"incline-db-press", setIndex:1, field:"weight",value:String(value)
        });
        qa.change(1)`);
      await p.wait("qa.active === 1");
      await p.evaluate("for(let i=2;i<=30;i++) qa.change(i); qa.hold=false");
      await p.ready();
      assert.deepEqual(await p.evaluate("JSON.stringify=qa.stringify; [qa.peak,qa.writes,qa.fragments]"),
        [1, [2, 3, 4], [["121"], ["121"]]]);
      const history = (await p.read()).wrapper.state.progressByPlan["bulk-pro"];
      assert.equal(mainRows(history.cycles[121])[0].weight, "30");
      assert.equal(history.cycles[120].opaque, "x".repeat(12000));
      await p.close();
    });

    await t.test("settled uncertain abort requires explicit retry, real notification detects stale peer", async () => {
      const a = await page("hint");
      const b = await page("hint");
      await a.ready();
      await b.ready();
      await a.evaluate("qa.abort=qa.loseAbort=true; qa.start()");
      await a.status("failed");
      assert.equal(await a.evaluate("qa.statuses.includes('uncertain')"), true);
      assert.equal(await a.read(), null);
      await a.evaluate("qa.retryPersistence()");
      await a.ready();
      await b.status("conflict");
      assert.deepEqual(await b.evaluate("qa.start(); qa.writes"), []);
      assert.equal((await a.read()).root.revision, 1);
      await a.close();
      await b.close();
    });

    await t.test("corrupt join, independent fragments, exact downloads and distinct captures across failed reloads", async () => {
      const a = await page("damaged");
      await a.ready();
      await a.evaluate("qa.start()");
      await a.ready();
      const valid = await a.read();
      await a.evaluate(`qa.mutate("sources", s => s.put(" \\ud800\\r\\n", "old"))`);
      await a.evaluate(`qa.mutate("meta", s => s.put(${JSON.stringify({ ...valid.root, protocol: 99 })}, "root"))`);
      const b = await page("damaged", "bulk-pro", "/plan/bulk-pro/day/d1");
      await b.wait("qa.persistence.mode === 'blocked'");
      assert.equal(await b.evaluate("qa.exportCommitted()"), null);
      assert.deepEqual(await b.evaluate("qa.start(); qa.writes"), []);
      const original = await download(b, "Export original record 1", "original-1");
      assert.deepEqual(original, Buffer.from("\ufeff \ud800\r\n", "utf16le"));
      await b.evaluate('qa.click("Look for readable records")');
      await b.wait("qa.persistence.recovery === 'found'");
      const partial = JSON.parse(await download(b, "Export readable fragments", "partial"));
      assert.equal(partial.partial, true);
      assert.equal(partial.records.find(r => r.store === "meta").value.protocol, 99);
      assert.deepEqual(partial.records.find(r => r.store === "cycles").value, valid.wrapper.state.progressByPlan["bulk-pro"].cycles[1]);
      const legacy = "training-app:v2:app-state";
      await a.evaluate(`localStorage.setItem("${legacy}", ""); localStorage.setItem("training-app:v1:app-state","old");
        localStorage.setItem("training-app:v2:recovery:test","copy")`);
      await b.wait("qa.persistence.captures.length === 3");
      assert.equal((await download(b, "Export captured V2 record 1", "captured-v2-1")).length, 0);
      await a.evaluate(`localStorage.setItem("${legacy}", "second")`);
      await b.wait("qa.persistence.captures.length === 4");
      await a.evaluate(`localStorage.removeItem("${legacy}")`);
      await b.evaluate('qa.click("Try again")');
      await b.wait("qa.persistence.mode === 'blocked'");
      assert.deepEqual(await b.evaluate(`qa.persistence.captures.map(r=>r.raw).sort()`), ["", "copy", "old", "second"]);
      assert.equal(await b.evaluate("qa.resetProgress === undefined && qa.restoreLegacyProgress === undefined"), true);
      await b.call("Emulation.setDeviceMetricsOverride", { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
      await b.evaluate(`const selector=document.querySelector("select"); selector.value="sr-Latn";
        selector.dispatchEvent(new Event("change",{bubbles:true}))`);
      await b.wait("document.body.textContent.includes('Potraži čitljive zapise')");
      assert.equal(await b.evaluate("document.documentElement.scrollWidth <= 320"), true);
      assert.deepEqual(await b.evaluate("qa.writes"), []);
      await a.close();
      await b.close();
    });
    await t.test("empty database with surviving legacy evidence stays blocked and makes no workout writes", async () => {
      const p = await page("legacy");
      await p.wait("qa.persistence.mode === 'blocked'");
      assert.equal(await p.read(), null);
      assert.deepEqual(await p.evaluate(`qa.start(); qa.send("RESET_APP_STATE");
        [qa.writes, qa.persistence.captures.map(record=>record.raw).sort(),
          localStorage.getItem("training-app:v1:app-state"), localStorage.getItem("training-app:v2:app-state")]`),
        [[], ["copy", "old"], "old", null]);
      await p.close();
    });
    assert.deepEqual(browser.exceptions, []);
  } finally {
    try { await browser?.send("Browser.close"); } catch { /* Chrome may already have exited. */ }
    browser?.close();
    if (child && child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill(); await exited;
    }
    await server?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
