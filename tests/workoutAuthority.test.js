import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { fixtureWorkoutAddress, fixtureWorkoutSession } from "./workoutRuntimeFixture.js";

let vite, appReducer, actions, appInitialState, getDayDetails, getCoreBlock;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom",
  });
  [
    { appReducer }, { APP_ACTIONS: actions }, { appInitialState }, { getDayDetails }, { getCoreBlockById: getCoreBlock },
  ] = await Promise.all([
    "state/appReducer.js", "state/appActions.js", "state/appInitialState.js", "data/dayDetails/index.js", "data/core/index.js",
  ].map((file) => vite.ssrLoadModule(`/src/${file}`)));
});
after(() => vite?.close());

const startedAt = "2026-12-01T10:00:00Z";
const closedAt = "2026-12-01T11:00:00Z";
const replayAt = "2026-12-01T12:00:00Z";
const current = (state, planId) => {
  const progress = state.progressByPlan[planId];
  return progress?.cycles[progress.currentCycleNumber] ?? null;
};
const send = (state, type, payload) => appReducer(state, { type, payload }, fixtureWorkoutSession);
const start = (state, planId) => send(state, actions.START_PLAN_CYCLE, {
  planId, expectedCycle: current(state, planId), startedAt,
});
const address = (state, planId, dayId) => ({ planId, dayId, ...fixtureWorkoutAddress(state, planId) });
const open = (state, planId, dayId) => send(state, actions.ENSURE_DAY_LOG, address(state, planId, dayId));
function progressDays(state, planId, dayIds) {
  for (const dayId of dayIds) {
    state = open(state, planId, dayId);
    state = send(state, actions.FINISH_DAY, { planId, dayId, finishedAt: closedAt, expectedCycle: current(state, planId) });
  }
  return state;
}

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: canonical Main, validated fields, desired Done, first close and stale rollover`, () => {
    const initial = start(appInitialState, planId);
    const state = open(initial, planId, "d1");
    const day = current(state, planId).dayLogs.d1;
    const exerciseIds = getDayDetails(planId, "d1").exerciseIds;
    const exerciseId = exerciseIds[0];
    const target = { ...address(state, planId, "d1"), exerciseId, setIndex: 1 };
    assert.deepEqual(Object.keys(day.mainExerciseLogs), exerciseIds);
    assert.equal(open(state, planId, "d1"), state);
    assert.equal(open(state, planId, "d2"), state);
    assert.equal(send(state, actions.UPDATE_EXERCISE_SET_FIELD, null), state);
    for (const payload of [
      { ...target, cycleNumber: 2 }, { ...target, workoutSession: 2 },
      { ...target, exerciseId: getDayDetails(planId, "d2").exerciseIds[0] },
      { ...target, setIndex: 99 }, { ...target, setIndex: "1" },
      { ...target, field: "reps", value: 8 }, { ...target, field: "reps", value: "31" },
      { ...target, field: "rir", value: "6" }, { ...target, field: "time", value: "1" },
    ]) assert.equal(send(state, actions.UPDATE_EXERCISE_SET_FIELD, { field: "reps", value: "8", ...payload }), state);
    const mainRow = (record) => current(record, planId).dayLogs.d1.mainExerciseLogs[exerciseId].sets[0];
    const weight = (record, value) => send(record, actions.UPDATE_EXERCISE_SET_FIELD, { ...target, field: "weight", value });
    const done = (record, isDone) => send(record, actions.SET_EXERCISE_SET_DONE, { ...target, isDone });
    let edited = weight(state, "25,");
    assert.equal(mainRow(edited).weight, "25.");
    edited = weight(edited, "25,5");
    assert.equal(mainRow(edited).weight, "25.5");
    assert.equal(weight(edited, "25,5"), edited);
    edited = send(edited, actions.UPDATE_EXERCISE_SET_FIELD, { ...target, field: "rir", value: "0" });
    assert.equal(mainRow(edited).rir, "0");
    for (const corrupt of ["exerciseId", "duplicate-index", "short-scaffold"]) {
      const invalid = structuredClone(edited);
      const log = current(invalid, planId).dayLogs.d1.mainExerciseLogs[exerciseId];
      if (corrupt === "exerciseId") log.exerciseId = "foreign";
      if (corrupt === "duplicate-index") log.sets[1].setIndex = 1;
      if (corrupt === "short-scaffold") log.sets.pop();
      assert.equal(weight(invalid, "40"), invalid);
      assert.equal(done(invalid, true), invalid);
    }
    edited = done(edited, true);
    assert.equal(mainRow(edited).isDone, true);
    assert.equal(done(edited, true), edited);
    edited = done(edited, false);
    assert.equal(mainRow(edited).isDone, false);
    assert.equal(done(edited, false), edited);

    assert.equal(send(edited, actions.MARK_EXERCISE_CLOSED, { ...target, closedAt: "bogus" }), edited);
    edited = send(edited, actions.MARK_EXERCISE_CLOSED, { ...target, closedAt });
    assert.equal(send(edited, actions.MARK_EXERCISE_CLOSED, { ...target, closedAt: replayAt }), edited);
    const closed = progressDays(edited, planId, ["d1", "d2", "d3", "d4", "d5", "d6"]);
    const corrected = weight(closed, "");
    assert.equal(mainRow(corrected).weight, "");
    assert.equal(current(corrected, planId).completedAt, closedAt);
    const rolled = open(start(closed, planId), planId, "d1");
    assert.equal(current(rolled, planId).cycleNumber, 2);
    assert.equal(weight(rolled, "42"), rolled);
    assert.equal(rolled.progressByPlan[planId].cycles[1], current(closed, planId));
  });

  test(`${planId}: Core block, exercise, scaffold and chronology guard existing data`, () => {
    const dayId = "d2";
    const active = open(progressDays(start(appInitialState, planId), planId, ["d1"]), planId, dayId);
    const coreBlockId = getDayDetails(planId, dayId).coreBlockId;
    const block = getCoreBlock(coreBlockId);
    const runtimeDay = (state) => current(state, planId).dayLogs[dayId];
    const ensure = (state, coreId) => send(state, actions.ENSURE_CORE_BLOCK_LOG, {
      ...address(state, planId, dayId), coreBlockId: coreId, coreExercises: [],
    });
    assert.equal(ensure(active, "wrong-block"), active);
    const finished = progressDays(active, planId, [dayId]);
    const ready = ensure(finished, coreBlockId);
    const coreLog = (state) => runtimeDay(state).coreBlockLog;
    assert.deepEqual(Object.keys(coreLog(ready).coreExerciseLogs), block.exerciseIds);
    assert.equal(runtimeDay(ready).mainExerciseLogs, runtimeDay(finished).mainExerciseLogs);
    assert.equal(runtimeDay(ready).finishedAt, closedAt);
    assert.equal(ensure(ready, coreBlockId), ready);
    const coreExerciseId = block.exerciseIds[0];
    const target = { ...address(ready, planId, dayId), coreBlockId, coreExerciseId, setIndex: 1 };
    const update = (state, payload) => send(state, actions.UPDATE_CORE_SET_FIELD, { ...target, field: "rir", value: "0", ...payload });
    const done = (state, isDone) => send(state, actions.SET_CORE_SET_DONE, { ...target, isDone });
    for (const patch of [
      { coreBlockId: "wrong-block" }, { coreExerciseId: "foreign-exercise" },
      { setIndex: 99 }, { field: "load" }, { field: "reps", value: "0" },
      { field: "time", value: "45" }, { value: 0 },
    ]) assert.equal(update(ready, patch), ready);
    const edited = update(ready);
    assert.equal(coreLog(edited).coreExerciseLogs[coreExerciseId].sets[0].rir, "0");
    assert.equal(update(edited), edited);
    const weighted = update(edited, { coreExerciseId: "decline-sit-up-weighted", field: "load", value: "12,5" });
    assert.equal(coreLog(weighted).coreExerciseLogs["decline-sit-up-weighted"].sets[0].load, "12.5");
    assert.equal(update(weighted, { coreExerciseId: "decline-sit-up-weighted", field: "load", value: "12.5" }), weighted);
    const timed = update(weighted, { coreExerciseId: "plank", field: "time", value: "30" });
    assert.equal(coreLog(timed).coreExerciseLogs.plank.sets[0].time, "30");
    const performed = done(edited, true);
    assert.equal(coreLog(performed).coreExerciseLogs[coreExerciseId].sets[0].isDone, true);
    assert.equal(done(performed, true), performed);
    assert.equal(coreLog(done(performed, false)).coreExerciseLogs[coreExerciseId].sets[0].isDone, false);

    for (const alter of [
      (cycle) => { cycle.currentDayId = "d1"; },
      (cycle) => { cycle.currentDayId = "unknown"; },
      (cycle) => { cycle.dayLogs[dayId].finishedAt = null; },
      (cycle) => { cycle.dayLogs[dayId].dayId = "d1"; },
      (cycle) => { cycle.dayLogs[dayId].coreBlockLog.coreBlockId = "wrong-block"; },
      (cycle) => { cycle.dayLogs[dayId].coreBlockLog.coreExerciseLogs[coreExerciseId].sets.pop(); },
    ]) {
      const corrupt = structuredClone(ready);
      alter(current(corrupt, planId));
      const before = JSON.stringify(corrupt);
      assert.equal(update(corrupt), corrupt);
      assert.equal(done(corrupt, true), corrupt);
      assert.equal(ensure(corrupt, coreBlockId), corrupt);
      assert.equal(JSON.stringify(corrupt), before);
    }

    const legacy = structuredClone(ready);
    current(legacy, planId).startedAt = null;
    const payload = { ...target, cycleStartedAt: null, field: "rir", value: "2" };
    assert.notEqual(send(legacy, actions.UPDATE_CORE_SET_FIELD, payload), legacy);
    assert.equal(appReducer(legacy, { type: actions.UPDATE_CORE_SET_FIELD, payload }, 2), legacy);
  });
}
