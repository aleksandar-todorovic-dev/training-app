import { appInitialState } from "../state/appInitialState.js";
import { commitWorkout, openWorkoutDatabase, readWorkout } from "./workoutDatabase.js";
import { prepareWorkoutWrite, sameValue } from "./workoutFormat.js";
import {
  captureLegacy, collectOriginals, collectRecovery, hasNoLegacyData, isWorkoutSource,
} from "./workoutRecovery.js";

// React retains the objects that confirmations address. The validated copy has
// different identities. Reuse its cycles wherever the reducer retained its input,
// including cycles archived since hydration.
function desiredWrapper(base, confirmed, state) {
  if (!base) return { version: 2, state };
  const progressByPlan = Object.fromEntries(Object.entries(state.progressByPlan).map(([id, plan]) => {
    const previous = confirmed.progressByPlan[id];
    const stored = base.wrapper.state.progressByPlan[id];
    if (previous === plan) return [id, stored];
    const cycles = Object.fromEntries(Object.entries(plan.cycles).map(([key, cycle]) =>
      [key, previous?.cycles[key] === cycle ? stored.cycles[key] : cycle]));
    return [id, { ...plan, cycles }];
  }));
  return { ...base.wrapper, state: { ...state, progressByPlan } };
}

export function createWorkoutSession(name, nextSession) {
  const listeners = new Set();
  let snapshot = {
    backend: "indexed", mode: "loading", saveStatus: null, workoutSession: 0, state: appInitialState,
    originals: [], captures: [], dirty: false, hasCommitted: false,
  };
  let epoch = 0;
  let active = false;
  let db, channel;
  let base = null;
  let confirmed, desired, flight;
  let busy = false;
  let checkRequested = false;

  function publish(change) {
    snapshot = { ...snapshot, ...change };
    listeners.forEach(listener => listener());
  }

  function capture() {
    const captures = captureLegacy(snapshot.captures);
    if (captures !== snapshot.captures) publish({ captures });
  }

  function original(key, raw) {
    if (!snapshot.originals.some(item => sameValue(key, item.key) && raw === item.raw)) {
      publish({ originals: [...snapshot.originals, { key, raw }] });
    }
  }

  function disconnect() {
    db?.close();
    db = null;
  }

  async function open(token) {
    if (db) return db;
    const connection = await openWorkoutDatabase(name);
    if (token !== epoch) {
      connection.close();
      return;
    }
    db = connection;
    connection.onversionchange = connection.onclose = () => {
      if (connection !== db) return;
      disconnect();
      publish({ mode: "blocked", saveStatus: flight ? "uncertain" : "conflict" });
    };
    return db;
  }

  async function hydrate() {
    if (!active || busy) return;
    busy = true;
    const token = ++epoch;
    disconnect();
    capture();
    publish({ mode: "loading", recovery: null });
    try {
      const connection = await open(token);
      if (!connection) return;
      await collectOriginals(connection, (key, raw) => {
        if (token === epoch) original(key, raw);
      });
      const loaded = await readWorkout(connection);
      if (token !== epoch || connection !== db) return;
      if (!loaded && (base || !hasNoLegacyData())) throw new Error("Missing authority");
      base = loaded;
      confirmed = desired = loaded?.wrapper.state ?? appInitialState;
      publish({
        mode: "ready", saveStatus: "confirmed", dirty: false, hasCommitted: !!base,
        workoutSession: nextSession(), state: confirmed, partial: null,
      });
    } catch {
      if (token === epoch) {
        disconnect();
        publish({ mode: "blocked", saveStatus: snapshot.workoutSession ? "conflict" : null });
      }
    } finally {
      if (token === epoch) {
        busy = false;
        if (checkRequested) drive();
      }
    }
  }

  function conflict() {
    flight = null;
    capture();
    publish({ mode: "blocked", saveStatus: "conflict" });
  }

  function acknowledge() {
    base = flight.attempt.next;
    confirmed = flight.state;
    flight = null;
    // Notification is best effort. It can neither confirm nor undo a commit.
    try { channel?.postMessage(base.root.revision); } catch { /* No channel. */ }
    const dirty = desired !== confirmed;
    publish({ hasCommitted: true, dirty, saveStatus: !db ? "conflict" : dirty ? "pending" : "confirmed",
      mode: db ? "ready" : "blocked" });
  }

  function failed() {
    flight = null;
    if (!db) return conflict();
    publish({ mode: "ready", saveStatus: "failed" });
  }

  // Called only after commitWorkout has settled (including transaction abort).
  // A fresh, complete read also guards explicit retry and lifecycle resumption.
  async function verify(token, retry) {
    const uncertain = !!flight;
    try {
      const connection = await open(token);
      if (!connection) return;
      const actual = await readWorkout(connection);
      if (token !== epoch || connection !== db) return;
      if (uncertain && sameValue(actual, flight.attempt.next)) return acknowledge();
      if (!sameValue(actual, base) || (!base && !hasNoLegacyData())) return conflict();
      if (uncertain) return failed();
      if (retry) publish({ saveStatus: "pending" });
    } catch {
      if (token !== epoch) return;
      if (uncertain) publish({ mode: "blocked", saveStatus: "uncertain" });
      else conflict();
    }
  }

  async function write(token) {
    if (sameValue(confirmed, desired)) {
      publish({ dirty: false, saveStatus: "confirmed" });
      return;
    }
    if (!base) {
      try { if (!hasNoLegacyData()) return conflict(); }
      catch { return conflict(); }
    }
    try {
      const wrapper = desiredWrapper(base, confirmed, desired);
      const attempt = prepareWorkoutWrite(base, { ...wrapper, savedAt: new Date().toISOString() });
      flight = { attempt, state: desired };
    } catch {
      return failed();
    }
    let result;
    try {
      result = await commitWorkout(db, flight.attempt);
    } catch (error) {
      if (token !== epoch) return;
      if (error.name === "WorkoutConflictError") return conflict();
      if (["AbortError", "QuotaExceededError"].includes(error.name)) return failed();
    }
    if (token !== epoch) return;
    if (result === flight.attempt.next) return acknowledge();
    publish({ mode: "blocked", saveStatus: "uncertain" });
    await verify(token, false);
  }

  // Serialize checks with writes. While awaiting IO only the latest accepted
  // reducer snapshot changes; the transaction always covers its own input.
  async function drive(retry = false) {
    if (!active || busy) return;
    busy = true;
    const token = epoch;
    try {
      if (retry) await verify(token, true);
      while (token === epoch && snapshot.mode === "ready") {
        if (checkRequested) {
          checkRequested = false;
          await verify(token, false);
        } else if (snapshot.saveStatus === "pending") {
          await write(token);
        } else break;
      }
    } finally {
      if (token === epoch) busy = false;
    }
  }

  function accept(state, workoutSession) {
    if (!active || workoutSession !== snapshot.workoutSession || !workoutSession || state === desired) return;
    desired = state;
    const paused = snapshot.mode !== "ready" || snapshot.saveStatus === "failed";
    publish({ dirty: true, saveStatus: paused ? snapshot.saveStatus : "pending" });
    drive();
  }

  async function recover() {
    if (!active || snapshot.mode !== "blocked" || snapshot.recovery === "reading") return;
    const token = epoch;
    capture();
    publish({ recovery: "reading" });
    try {
      const partial = await collectRecovery(name, (key, raw) => {
        if (token === epoch) original(key, raw);
      });
      if (token === epoch) publish({ recovery: partial ? "found" : "empty", partial });
    } catch {
      if (token === epoch) publish({ recovery: "empty" });
    }
  }

  function connect() {
    active = true;
    const token = ++epoch;
    // StrictMode's discarded effect must not start a second open.
    queueMicrotask(() => { if (epoch === token) hydrate(); });
    function check() {
      if (!active || snapshot.mode === "blocked") return;
      checkRequested = true;
      drive();
    }
    function visible() { if (!document.hidden) check(); }
    function resume(event) { if (event.persisted) check(); }
    function storage(event) {
      if (!isWorkoutSource(event.key)) return;
      capture();
      if (!base) check();
    }
    try {
      channel = new BroadcastChannel(name);
      channel.onmessage = check;
    } catch { /* The transaction still checks authority. */ }
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      epoch++;
      busy = false;
      channel?.close();
      disconnect();
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", visible);
    };
  }

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => snapshot,
    connect, accept, recover,
    canEdit: id => active && snapshot.mode === "ready" && id === snapshot.workoutSession,
    retry(expected) {
      if (expected !== snapshot) return;
      if (["failed", "uncertain"].includes(snapshot.saveStatus)) drive(true);
      else if (snapshot.mode === "blocked") hydrate();
    },
    exportCommitted: () => base && JSON.stringify(base.wrapper),
    exportMemory: () => snapshot.dirty
      ? JSON.stringify({ ...base?.wrapper, version: 2, savedAt: new Date().toISOString(), state: desired }) : null,
  };
}
