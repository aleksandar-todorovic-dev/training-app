import { StrictMode, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import AppRouter from "../src/app/router";
import { LocaleProvider } from "../src/i18n/LocaleProvider";
import { IndexedWorkoutProvider } from "../src/state/AppStateProvider";
import { useAppState } from "../src/state/useAppState";
import { openWorkoutDatabase, readWorkout } from "../src/storage/workoutDatabase";
import "../src/index.css";

// Only imported by the loopback test harness. Faults surround real requests,
// transactions and their acknowledgements. Never ship a storage switch.
const flags = new URLSearchParams(location.search);
const name = flags.get("db");
const planId = flags.get("plan");
const root = createRoot(document.getElementById("root"));
const qa = window.qa = {
  name, planId, opens: 0, writes: [], statuses: [], hold: false, active: 0, peak: 0,
  go(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  },
  cycle() {
    const plan = qa.state.progressByPlan[planId];
    return plan?.cycles[plan.currentCycleNumber] ?? null;
  },
  send(type, payload) {
    flushSync(() => qa.dispatch({ type, payload: { planId, ...payload } }));
  },
  start() {
    qa.send("START_PLAN_CYCLE", { expectedCycle: qa.cycle(), startedAt: "2026-12-15T10:00:00Z" });
  },
  edit(type, dayId, fields) {
    const { cycleNumber, startedAt } = qa.cycle();
    qa.send(type, { workoutSession: qa.workoutSession, cycleNumber, cycleStartedAt: startedAt, dayId, ...fields });
  },
  select(id) { qa.send("SELECT_PLAN", { planId: id }); },
  input(value) {
    const input = document.querySelector('[name="set-1-weight"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  },
  click(text) {
    const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text);
    if (!button || button.disabled) throw Error("Missing button: " + text);
    button.click();
  },
  async read() {
    const db = await openWorkoutDatabase(name);
    try { return await readWorkout(db); } finally { db.close(); }
  },
  async mutate(store, work) {
    const db = await openWorkoutDatabase(name);
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        work(tx.objectStore(store));
      });
    } finally { db.close(); }
  },
  mount() {
    root.render(<StrictMode><LocaleProvider><IndexedWorkoutProvider key={qa.mountId++} databaseName={name}>
      <Probe /><AppRouter />
    </IndexedWorkoutProvider></LocaleProvider></StrictMode>);
  },
  mountId: 0,
};

export function Probe() {
  const context = useAppState();
  useLayoutEffect(() => {
    Object.assign(qa, context);
    qa.statuses.push(context.persistence.saveStatus);
  });
  return null;
}

const put = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function(value, key) {
  const request = put.apply(this, arguments);
  if (this.name !== "meta" || key !== "root") return request;
  qa.writes.push(value.revision);
  qa.peak = Math.max(qa.peak, ++qa.active);
  const tx = this.transaction;
  tx.addEventListener("complete", () => qa.active--);
  tx.addEventListener("abort", () => qa.active--);
  const keepAlive = () => {
    if (qa.abort) { qa.abort = false; tx.abort(); }
    else if (qa.hold) this.count().onsuccess = keepAlive;
  };
  request.addEventListener("success", keepAlive);
  return request;
};

const open = IDBFactory.prototype.open;
IDBFactory.prototype.open = function(...args) {
  const request = open.apply(this, args);
  if (args[0] === name) {
    qa.opens++;
    if (flags.has("blocked") && qa.opens === 1) {
      queueMicrotask(() => request.dispatchEvent(new Event("blocked")));
    }
  }
  return request;
};

const post = BroadcastChannel.prototype.postMessage;
BroadcastChannel.prototype.postMessage = function(...args) {
  if (qa.breakNotify) throw Error("Test notification failure");
  return post.apply(this, args);
};
window.confirm = () => !!qa.confirm;
if (flags.has("delay")) qa.delay = new Promise(resolve => { qa.release = resolve; });
qa.mount();
