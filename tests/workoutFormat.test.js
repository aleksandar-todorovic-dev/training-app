import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { fixtureWorkoutAddress, fixtureWorkoutSession } from "./workoutRuntimeFixture.js";
import { decodeWorkout, joinWorkout, prepareWorkoutWrite, splitWorkout } from "../src/storage/workoutFormat.js";

const cycle = (cycleNumber, completedAt = null) => ({
  planId: "past", cycleNumber, currentDayId: "old", startedAt: null, completedAt, dayLogs: {},
});
const archived = {
  ...cycle(2, "then"),
  methodBindings: { revision: 900, future: ["", null, 0, false] },
  dayLogs: { old: {
    dayId: "old", finishedAt: "then",
    mainExerciseLogs: { lift: {
      exerciseId: "lift", closedAt: null,
      sets: [
        { setIndex: 1, weight: " 01,2 ", reps: "", rir: "0", isDone: false,
          methodLog: { choice: "record", phases: { x: { execution: "partial", raw: 0, extra: null } } } },
        { setIndex: 3, weight: "", reps: "0", rir: "", isDone: true },
      ],
    } },
    coreBlockLog: { coreBlockId: "core", closedAt: null, coreExerciseLogs: {
      plank: { coreExerciseId: "plank", closedAt: null,
        sets: [{ setIndex: 1, load: "", reps: "", time: "0", rir: "", isDone: false }] },
    } },
  } },
};
const plan = { currentCycleNumber: 7, extra: null, cycles: { 2: archived, 7: cycle(7) } };
const expected = {
  version: 2, future: JSON.parse('{"__proto__":"opaque"}'),
  state: { selectedPlanId: null, extra: "\ud800", progressByPlan: { past: plan } },
};
const header = {
  version: 2, future: expected.future,
  state: { selectedPlanId: null, extra: "\ud800", progressByPlan: {
    past: { currentCycleNumber: 7, extra: null, cycles: [2, 7] },
  } },
};
const root = {
  installationId: "installation", generation: 4, revision: 18, phase: "active",
  protocol: 1, format: 1, lastWriteId: "write", header,
};
const base = decodeWorkout(root, [archived, cycle(7)]);
const edit = mutate => {
  const copy = structuredClone(expected);
  mutate(copy.state.progressByPlan.past, copy);
  return copy;
};

test("physical and logical values match independent sparse, opaque Main/Core/method fixtures", () => {
  const parts = splitWorkout(expected);
  assert.deepEqual(parts, { header, cycles: [archived, cycle(7)] });
  assert.deepEqual(joinWorkout(header, [cycle(7), archived]), expected);
  parts.cycles[0].methodBindings.future.pop();
  assert.equal(archived.methodBindings.future.length, 4);
  assert.deepEqual(base.wrapper, expected);
  assert.throws(() => { base.wrapper.state.progressByPlan.past.cycles[2].startedAt = "changed"; });
  const special = structuredClone(expected);
  special.state.progressByPlan = { ["__proto__"]: {
    currentCycleNumber: 1, cycles: { 1: { ...cycle(1), planId: "__proto__" } },
  } };
  const { header: metadata, cycles } = splitWorkout(special);
  assert.deepEqual(joinWorkout(metadata, cycles), special);
});

test("missing, replaced, duplicate, orphan, malformed and non-canonical records fail closed", () => {
  for (const records of [
    [cycle(7)], [cycle(3), cycle(7)], [archived, archived, cycle(7)],
    [archived, cycle(7), cycle(8)], [archived, { ...cycle(7), planId: "other" }],
    [archived, { ...cycle(7), dayLogs: [] }], [archived, cycle("7")],
  ]) assert.throws(() => joinWorkout(header, records));
  for (const numbers of [[2, 2, 7], [7, 2], [2, "7"], [2, 8]]) {
    const copy = structuredClone(header);
    copy.state.progressByPlan.past.cycles = numbers;
    assert.throws(() => joinWorkout(copy, [archived, cycle(7)]));
  }
  for (const mutate of [
    p => { p.cycles["02"] = p.cycles[2]; delete p.cycles[2]; },
    p => { p.currentCycleNumber = 3; },
    p => { p.cycles[7].planId = "other"; },
    p => { p.cycles[7].cycleNumber = Number.MAX_SAFE_INTEGER + 1; },
    p => { p.cycles[7].extra = undefined; },
    p => { p.cycles[7].dayLogs = new Date(); },
    p => { p.cycles[2].dayLogs.old.mainExerciseLogs.lift.sets[0].methodLog.phases.x.execution = "unknown"; },
  ]) {
    const input = edit(mutate);
    assert.throws(() => splitWorkout(input));
    assert.throws(() => prepareWorkoutWrite(base, input));
  }
});

test("no removal, renumbering, pointer takeover, silent archive edits or revision overflow", () => {
  for (const mutate of [
    (_, w) => { w.state.progressByPlan = {}; },
    p => { delete p.cycles[2]; },
    p => { delete p.cycles[2]; p.cycles[3] = cycle(3); },
    p => { p.cycles[2].methodBindings.future[2] = ""; },
    p => { p.currentCycleNumber = 2; },
    p => { p.cycles[8] = cycle(8); p.currentCycleNumber = 8; },
    p => { p.cycles[7].completedAt = "end"; p.cycles[9] = cycle(9); p.currentCycleNumber = 9; },
  ]) assert.throws(() => prepareWorkoutWrite(base, edit(mutate)));
  const closed = decodeWorkout(root, [archived, cycle(7, "closed")]);
  assert.throws(() => prepareWorkoutWrite(closed, expected));
  const max = decodeWorkout({ ...root, revision: Number.MAX_SAFE_INTEGER }, [archived, cycle(7)]);
  assert.throws(() => prepareWorkoutWrite(max, { ...expected, savedAt: "later" }));
  for (const invalid of [{ format: 2 }, { generation: 0 }, { protocol: 2 }, { phase: "prepared" },
    { installationId: "" }, { lastWriteId: null }, { revision: 1.5 }, { unknown: true }]) {
    assert.throws(() => decodeWorkout({ ...root, ...invalid }, [archived, cycle(7)]));
  }
});

test("semantic no-op, metadata-only change, immutable final edits and multiple successors", () => {
  assert.equal(prepareWorkoutWrite(base, structuredClone(expected)), null);
  const metadata = prepareWorkoutWrite(base, { ...expected, state: { ...base.wrapper.state, selectedPlanId: "past" } });
  assert.deepEqual(metadata.changes, []);
  assert.equal(metadata.next.wrapper.state.progressByPlan.past.cycles[2], base.wrapper.state.progressByPlan.past.cycles[2]);
  const input = edit(p => {
    p.cycles[7] = { ...cycle(7, "end"), final: "0" };
    p.cycles[8] = cycle(8, "end");
    p.cycles[9] = cycle(9);
    p.currentCycleNumber = 9;
  });
  const wanted = structuredClone(input);
  const attempt = prepareWorkoutWrite(base, input);
  input.state.progressByPlan.past.cycles[7].final = "late";
  assert.deepEqual(attempt.next.wrapper, wanted);
  assert.deepEqual(attempt.changes.map(c => c.cycle.cycleNumber), [7, 8, 9]);
  assert.equal(attempt.next.root.revision, 19);
  assert.equal(attempt.next.root.generation, 4);
  assert.notEqual(attempt.next.root.lastWriteId, root.lastWriteId);
});

test("completed current cycles accept reducer corrections until rollover", async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)), appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => vite.close());
  const { appReducer } = await vite.ssrLoadModule("/src/state/appReducer.js");
  const { APP_ACTIONS: actions } = await vite.ssrLoadModule("/src/state/appActions.js");
  const { appInitialState } = await vite.ssrLoadModule("/src/state/appInitialState.js");
  const { getPlanById } = await vite.ssrLoadModule("/src/data/plans/index.js");
  const finishedAt = "2026-12-01T12:00:00Z";

  for (const planId of ["bulk-pro", "cut-pro"]) {
    const send = (state, type, payload) =>
      appReducer(state, { type, payload: { planId, ...payload } }, fixtureWorkoutSession);
    const first = state => state.progressByPlan[planId].cycles[1];
    let state = send(appInitialState, actions.START_PLAN_CYCLE, {
      expectedCycle: null, startedAt: "2026-12-01T10:00:00Z",
    });
    for (const dayId of getPlanById(planId).dayOrder) {
      state = send(state, actions.ENSURE_DAY_LOG, { dayId, ...fixtureWorkoutAddress(state, planId) });
      state = send(state, actions.FINISH_DAY, { dayId, expectedCycle: first(state), finishedAt });
    }
    assert.equal(first(state).completedAt, finishedAt);
    const confirmed = prepareWorkoutWrite(null, { version: 2, state }).next;
    const exerciseId = Object.keys(first(state).dayLogs.d1.mainExerciseLogs)[0];
    const row = cycle => cycle.dayLogs.d1.mainExerciseLogs[exerciseId].sets[0];
    const corrected = send(state, actions.UPDATE_EXERCISE_SET_FIELD, {
      ...fixtureWorkoutAddress(state, planId), dayId: "d1", exerciseId, setIndex: 1, field: "weight", value: "25,5",
    });
    const expectedCycle = structuredClone(first(state));
    row(expectedCycle).weight = "25.5";
    assert.notEqual(corrected, state);
    assert.deepEqual(first(corrected), expectedCycle);

    for (const rollover of [false, true]) {
      await t.test(`${planId}: correction ${rollover ? "with rollover in one write" : "without rollover"}`, () => {
        const desired = rollover ? send(corrected, actions.START_PLAN_CYCLE, {
          expectedCycle: first(corrected), startedAt: "2026-12-02T10:00:00Z",
        }) : corrected;
        assert.equal(desired.progressByPlan[planId].currentCycleNumber, rollover ? 2 : 1);
        const wrapper = { version: 2, state: desired };
        const attempt = prepareWorkoutWrite(confirmed, wrapper);
        assert.deepEqual(attempt.changes.map(change => change.cycle.cycleNumber), rollover ? [1, 2] : [1]);
        assert.deepEqual(attempt.changes[0].before, first(state));
        assert.deepEqual(attempt.changes[0].cycle, expectedCycle);
        assert.deepEqual(attempt.next.wrapper, wrapper);
        assert.equal(attempt.next.root.revision, confirmed.root.revision + 1);
        for (const marker of [null, "replaced"]) {
          const altered = structuredClone(wrapper);
          first(altered.state).completedAt = marker;
          assert.throws(() => prepareWorkoutWrite(confirmed, altered));
        }
        if (rollover) {
          const altered = structuredClone(wrapper);
          row(first(altered.state)).weight = "45";
          assert.throws(() => prepareWorkoutWrite(attempt.next, altered), /Archived cycle changed/);
        }
      });
    }
  }
});

test("corrections preserve existing closure markers and allow delayed Core logging", () => {
  const completed = structuredClone(archived);
  completed.cycleNumber = 7;
  const day = completed.dayLogs.old;
  day.mainExerciseLogs.lift.closedAt = "main";
  day.coreBlockLog.closedAt = "block";
  day.coreBlockLog.coreExerciseLogs.plank.closedAt = "core";
  const confirmed = decodeWorkout(root, [archived, completed]);
  for (const alter of [
    c => { c.startedAt = "other"; },
    c => { c.currentDayId = "other"; },
    c => { delete c.dayLogs.old; },
    c => { c.dayLogs.old.finishedAt = null; },
    c => { c.dayLogs.old.mainExerciseLogs.lift.closedAt = "other"; },
    c => { c.dayLogs.old.coreBlockLog = null; },
    c => { c.dayLogs.old.coreBlockLog.closedAt = null; },
    c => { c.dayLogs.old.coreBlockLog.coreExerciseLogs.plank.closedAt = "other"; },
  ]) {
    const altered = structuredClone(confirmed.wrapper);
    alter(altered.state.progressByPlan.past.cycles[7]);
    assert.throws(() => prepareWorkoutWrite(confirmed, altered), /Invalid or unsupported workout format/);
  }
  const delayed = structuredClone(archived.dayLogs.old.coreBlockLog);
  day.coreBlockLog = null;
  const withoutCore = decodeWorkout(root, [archived, completed]);
  const desired = structuredClone(withoutCore.wrapper);
  desired.state.progressByPlan.past.cycles[7].dayLogs.old.coreBlockLog = delayed;
  assert.deepEqual(prepareWorkoutWrite(withoutCore, desired).next.wrapper, desired);
});
