import { appInitialState } from "../state/appInitialState.js";
import {
  activateInstallation, commitWorkout, openWorkoutDatabase, prepareInstallation,
  readInstallation, readWorkout, resetInstallation,
} from "./workoutDatabase.js";
import { prepareWorkoutWrite, sameValue } from "./workoutFormat.js";
import {
  collectOriginals, collectRecovery, inspectLegacy, isWorkoutSource, legacyChoice, legacyDiffers,
  rememberRecords, sortedSources,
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
  let review = null;
  let sourceChange = 0;
  let adoptionRequired = false;

  function publish(change) {
    snapshot = { ...snapshot, ...change };
    listeners.forEach(listener => listener());
  }

  function capture(extra = [], originals) {
    const { records, complete, observed } = inspectLegacy(originals);
    const captures = rememberRecords(snapshot.captures, [...records, ...extra]);
    if (captures !== snapshot.captures || snapshot.incomplete !== !complete) {
      publish({ captures, incomplete: !complete });
    }
    return { sources: complete ? sortedSources(records) : null, observed };
  }

  function noLegacy() {
    return capture().sources?.length === 0 && !snapshot.captures.length;
  }

  function original(key, raw) {
    const originals = rememberRecords(snapshot.originals, [{ key, raw }]);
    if (originals !== snapshot.originals) publish({ originals });
  }

  function adopt(installation, reset = false) {
    review = null;
    adoptionRequired = false;
    base = installation?.workout ?? null;
    confirmed = desired = base?.wrapper.state ?? appInitialState;
    publish({
      mode: "ready", saveStatus: "confirmed", dirty: false, hasCommitted: !!base,
      workoutSession: nextSession(), state: confirmed, partial: null, recovery: null,
      originals: installation?.sources ?? [], review: null, problem: null, reset,
    });
  }

  function offer(choice) {
    review = choice;
    if (choice.kind === "adopt") adoptionRequired = true;
    const { kind, source, reason, wrapper, installation } = choice;
    const plans = (wrapper ?? installation.workout.wrapper).state.progressByPlan;
    const summary = Object.entries(plans).map(([id, plan]) => ({
      id, count: Object.keys(plan.cycles).length, current: plan.currentCycleNumber,
    }));
    publish({ mode: "blocked", saveStatus: null, problem: null,
      review: { kind, source, reason, summary, resume: kind === "transfer" && !!installation } });
  }

  function block(problem) {
    review = null;
    publish({ mode: "blocked", saveStatus: snapshot.workoutSession ? "conflict" : null,
      review: null, problem });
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
      review = null;
      publish({ mode: "blocked", review: null, saveStatus: flight ? "uncertain" : "conflict" });
    };
    return db;
  }

  async function hydrate() {
    if (!active || busy) return;
    busy = true;
    const token = ++epoch;
    disconnect();
    review = null;
    publish({ mode: "loading", recovery: null, review: null, problem: null });
    const initial = capture();
    try {
      const connection = await open(token);
      if (!connection) return;
      let loaded;
      try { loaded = await readInstallation(connection); }
      catch (error) {
        await collectOriginals(connection, (key, raw) => {
          if (token === epoch) original(key, raw);
        });
        throw error;
      }
      if (token !== epoch || connection !== db) return;
      const latest = capture([], loaded?.sources);
      if (loaded) publish({ originals: rememberRecords(snapshot.originals, loaded.sources) });
      if (loaded?.workout.root.phase === "active") {
        // A surviving old client can change originals after activation. The
        // only adoption offered is the verified IDB, never another import.
        if (adoptionRequired || (loaded.sources.length &&
            (legacyDiffers(loaded.sources, initial) || legacyDiffers(loaded.sources, latest)))) {
          return offer({ kind: "adopt", installation: loaded });
        }
        return adopt(loaded);
      }
      const { sources } = latest;
      if (base || adoptionRequired) return block("changed");
      if (!sources) return block("incomplete");
      if (loaded && !sameValue(loaded.sources, sources)) return block("changed");
      if (!sources.length) {
        if (snapshot.captures.length || snapshot.originals.length) return block("changed");
        return adopt(null);
      }
      const choice = legacyChoice(sources);
      if (loaded && !sameValue(loaded.workout.wrapper, choice.wrapper)) return block("changed");
      offer({ ...choice, kind: "transfer", sources, installation: loaded, sourceChange });
    } catch {
      if (token === epoch) {
        disconnect();
        block("unavailable");
      }
    } finally {
      if (token === epoch) {
        busy = false;
        if (checkRequested) drive();
      }
    }
  }

  function notify() {
    try { channel?.postMessage(base.root.revision); } catch { /* No channel. */ }
  }

  // The reset button stays disabled while the queue drains. Freeze the route
  // before reading the exact installation for the separate confirmation.
  async function reviewReset(expected) {
    if (!active || busy || expected !== snapshot || snapshot.mode !== "ready" ||
        snapshot.saveStatus !== "confirmed" || snapshot.dirty || flight || !base) return;
    busy = true;
    const token = epoch;
    const connection = db;
    publish({ mode: "loading", reset: false });
    try {
      const installation = await readInstallation(connection);
      if (token !== epoch || db !== connection) return;
      if (snapshot.dirty || !sameValue(installation?.workout, base)) return block("changed");
      capture();
      publish({ originals: rememberRecords(snapshot.originals, installation.sources) });
      offer({ kind: "reset", installation });
    } catch {
      if (token === epoch) block("unavailable");
    } finally {
      if (token === epoch) busy = false;
    }
  }

  async function confirmReview(expected) {
    if (!active || busy || !review || expected !== snapshot || snapshot.recovery === "reading") return;
    const choice = review;
    const token = ++epoch;
    const connection = db;
    const current = () => token === epoch && db === connection;
    const unchanged = () => current() && choice.sourceChange === sourceChange &&
      sameValue(capture().sources, choice.sources);
    busy = true;
    review = null;
    publish({ mode: "loading", review: null });
    try {
      let actual;
      if (choice.kind === "reset") {
        if (snapshot.dirty || flight) return block("changed");
        actual = await resetInstallation(connection, choice.installation);
      } else if (choice.kind === "adopt") {
        actual = await readInstallation(connection);
        if (!sameValue(actual, choice.installation)) throw Error("Stale adoption");
      } else {
        if (!unchanged()) throw Error("Stale consent");
        const prepared = choice.installation ??
          await prepareInstallation(connection, choice.wrapper, choice.sources, unchanged);
        if (!current()) return;
        publish({ originals: rememberRecords(snapshot.originals, prepared.sources) });
        if (!unchanged()) return block("changed");
        actual = await activateInstallation(connection, prepared, unchanged);
        if (!current()) return;
        if (!unchanged()) return offer({ kind: "adopt", installation: actual });
      }
      if (!current()) return;
      adopt(actual, choice.kind === "reset");
      if (choice.kind !== "adopt") notify();
    } catch {
      if (current()) {
        capture();
        block(choice.kind === "reset" ? "reset" : "changed");
      }
    } finally {
      if (token === epoch) {
        busy = false;
        if (checkRequested) drive();
      }
    }
  }

  function cancelReview(expected) {
    if (!review || expected !== snapshot || busy) return;
    if (review.kind !== "reset") return block("cancelled");
    review = null;
    publish({ mode: "ready", saveStatus: "confirmed", review: null });
    checkRequested = true;
    drive();
  }

  function conflict() {
    flight = null;
    capture();
    publish({ mode: "blocked", saveStatus: "conflict" });
  }

  function acknowledge() {
    // A non-cooperating legacy tab may still write during the first transaction.
    // Keep our verified save exportable and pause if that race is observed.
    const lateSource = !base && !noLegacy();
    base = flight.attempt.next;
    confirmed = flight.state;
    flight = null;
    // Notification is best effort. It can neither confirm nor undo a commit.
    notify();
    const dirty = desired !== confirmed;
    const blocked = !db || lateSource;
    publish({ hasCommitted: true, dirty, saveStatus: blocked ? "conflict" : dirty ? "pending" : "confirmed",
      mode: blocked ? "blocked" : "ready" });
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
      if (!sameValue(actual, base) || (!base && !noLegacy())) return conflict();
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
    if (!base && !noLegacy()) return conflict();
    try {
      const wrapper = desiredWrapper(base, confirmed, desired);
      const attempt = prepareWorkoutWrite(base, { ...wrapper, savedAt: new Date().toISOString() });
      flight = { attempt, state: desired };
    } catch {
      return failed();
    }
    let result;
    try {
      result = await commitWorkout(db, flight.attempt, noLegacy);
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
    publish({ dirty: true, reset: false, saveStatus: paused ? snapshot.saveStatus : "pending" });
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
      sourceChange++;
      capture(event.key === null ? [] : [event.oldValue, event.newValue].map(raw => ({ key: event.key, raw })));
      if (review?.kind === "transfer") block("changed");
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
    connect, accept, recover, reviewReset, confirmReview, cancelReview,
    refreshCopies() { capture(); publish({ checkedCopies: true }); },
    exportAdoption: () => review?.kind === "adopt" ? JSON.stringify(review.installation.workout.wrapper) : null,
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
