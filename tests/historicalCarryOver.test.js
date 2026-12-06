import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { fixtureWorkoutAddress, fixtureWorkoutSession } from "./workoutRuntimeFixture.js";

let vite, reduce, actions, persistence, keys, ordinary, core, available;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  const load = (path) => vite.ssrLoadModule(`/src/${path}`);
  [
    { appReducer: reduce }, { APP_ACTIONS: actions },
    { createAppStatePersistence: persistence, WORKOUT_STORAGE_KEYS: keys },
    { buildCarryOverSetValues: ordinary, hasCarryOverValuesForExercise: available },
    { buildCoreCarryOverSetValues: core },
  ] = await Promise.all([
    "state/appReducer.js", "state/appActions.js", "storage/appStateStorage.js",
    "utils/runtime/carryOverHelpers.js", "utils/runtime/coreCarryOverHelpers.js",
  ].map(load));
});
after(() => vite?.close());

const weighted = "decline-sit-up-weighted";
const unloaded = "hanging-leg-raise-strict";
const timed = "plank";
const time = "2026-12-01T12:00:00Z";
const blank = { load: "", reps: "", time: "", rir: "" };
const performed = (setIndex, fields = {}) => ({
  setIndex, load: "12.50 ", reps: "legacy reps", time: "", rir: "0", isDone: true, ...fields,
});
const log = (id, sets) => ({ coreExerciseId: id, sets, closedAt: null });
const previous = (planId, number) => ({
  planId, cycleNumber: number, currentDayId: "d2", startedAt: null, completedAt: null,
  dayLogs: {
    d2: { dayId: "d2", finishedAt: null, mainExerciseLogs: {}, coreBlockLog: {
      coreBlockId: "core-a", closedAt: null, coreExerciseLogs: { [weighted]: log(weighted, [performed(1)]) },
    } },
  },
});
const block = (cycle) => cycle.dayLogs.d2.coreBlockLog;
const weightedRows = (cycle) => block(cycle).coreExerciseLogs[weighted].sets;
const cycleIn = (state, planId) => {
  const progress = state.progressByPlan[planId];
  return progress.cycles[progress.currentCycleNumber];
};
const run = (state, planId, type, dayId = "d2") => reduce(state, { type, payload: {
  planId, dayId, coreBlockId: "core-a", expectedCycle: cycleIn(state, planId),
  finishedAt: time, ...fixtureWorkoutAddress(state, planId),
} }, fixtureWorkoutSession);

function currentState(planId, history, currentCycleNumber = 15) {
  const active = { ...previous(planId, currentCycleNumber), currentDayId: "d1", dayLogs: {} };
  const state = { selectedPlanId: planId, progressByPlan: {
    [planId]: { currentCycleNumber, cycles: { ...history, [currentCycleNumber]: active } },
  } };
  const d1 = run(state, planId, actions.ENSURE_DAY_LOG, "d1");
  const closed = run(d1, planId, actions.FINISH_DAY, "d1");
  return run(closed, planId, actions.ENSURE_DAY_LOG);
}

function hydrate(planId, state) {
  const values = new Map([[keys.v2, JSON.stringify({ version: 2, savedAt: time, state })]]);
  const open = () => persistence({ getStorage: () => ({
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); },
  }), now: () => time });
  const session = open();
  assert.equal(session.getSnapshot().mode, "ready");
  const loaded = session.getSnapshot().state;
  const constructed = run(loaded, planId, actions.ENSURE_CORE_BLOCK_LOG);
  assert.notEqual(constructed, loaded);
  assert.equal(session.save(constructed), true);
  return open().getSnapshot().state;
}

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: wrong historical Core block cannot seed a deferred block or survive as prefill after reload`, () => {
    const older = previous(planId, 1);
    const newer = previous(planId, 8);
    block(newer).coreBlockId = "core-c";
    weightedRows(newer)[0].load = "77";
    const history = { 1: older, 8: newer };
    const ready = currentState(planId, history);
    const d2Finished = run(ready, planId, actions.FINISH_DAY);
    assert.equal(cycleIn(d2Finished, planId).currentDayId, "d3");
    const reloaded = hydrate(planId, d2Finished);
    const cycle = cycleIn(reloaded, planId);
    assert.deepEqual(weightedRows(cycle), [
      performed(1, { isDone: false }),
      { ...blank, setIndex: 2, isDone: false }, { ...blank, setIndex: 3, isDone: false },
    ]);
    assert.equal(block(cycle).closedAt, null);
    assert.equal(block(cycle).coreExerciseLogs[weighted].closedAt, null);
    assert.equal(cycle.dayLogs.d2.finishedAt, time);
    assert.deepEqual(cycle.dayLogs.d2.mainExerciseLogs, cycleIn(d2Finished, planId).dayLogs.d2.mainExerciseLogs);
    assert.deepEqual(reloaded.progressByPlan[planId].cycles[1], older);
    assert.deepEqual(reloaded.progressByPlan[planId].cycles[8], newer);
  });

  test(`${planId}: Core copies only applicable nonblank fields from individually eligible rows`, () => {
    const older = previous(planId, 1), newer = previous(planId, 8);
    weightedRows(newer)[0] = performed(1, { load: "  ", reps: "7", time: "999", rir: "" });
    const logs = block(newer).coreExerciseLogs;
    logs[timed] = log(timed, [performed(1, { load: "88", reps: "15", time: "0" })]);
    logs[unloaded] = log(unloaded, [performed(1, { load: "88", reps: "0", time: "999" })]);
    const saved = hydrate(planId, currentState(planId, { 1: older, 8: newer }));
    const result = block(cycleIn(saved, planId)).coreExerciseLogs;
    assert.deepEqual(result[weighted].sets[0], { ...blank, setIndex: 1, load: "12.50 ", reps: "7", rir: "0", isDone: false });
    assert.deepEqual(result[timed].sets[0], { ...blank, setIndex: 1, time: "0", rir: "0", isDone: false });
    assert.deepEqual(result[unloaded].sets[0], { ...blank, setIndex: 1, reps: "0", rir: "0", isDone: false });
    assert.deepEqual(saved.progressByPlan[planId].cycles[8], newer);
  });
}

for (const [label, alter] of Object.entries({
  "wrong plan": (cycle) => { cycle.planId = "cut-pro"; },
  "wrong cycle identity": (cycle) => { cycle.cycleNumber = 7; },
  "wrong day identity": (cycle) => { cycle.dayLogs.d2.dayId = "d3"; },
  "wrong exercise identity": (cycle) => { block(cycle).coreExerciseLogs[weighted].coreExerciseId = unloaded; },
  "duplicate index": (cycle) => { weightedRows(cycle).push(performed(1)); },
  "invalid index": (cycle) => { weightedRows(cycle)[0].setIndex = "1"; },
  "non-prescribed index": (cycle) => { weightedRows(cycle)[0].setIndex = 4; },
  "unperformed row": (cycle) => { weightedRows(cycle)[0].isDone = false; },
  "invalid field type": (cycle) => { weightedRows(cycle)[0].rir = null; },
})) {
  test(`historical Core ignores ${label} without hiding an older eligible row`, () => {
    const planId = "bulk-pro";
    const source = previous(planId, 8);
    weightedRows(source)[0].load = "77";
    alter(source);
    for (const hasOlder of [false, true]) {
      const history = hasOlder ? { 1: previous(planId, 1), 8: source } : { 8: source };
      const state = currentState(planId, history);
      const next = run(state, planId, actions.ENSURE_CORE_BLOCK_LOG);
      assert.deepEqual(weightedRows(cycleIn(next, planId))[0], hasOlder
        ? performed(1, { isDone: false }) : { ...blank, setIndex: 1, isDone: false });
      assert.equal(next.progressByPlan[planId].cycles[8], source);
    }
  });
}

test("Core requires membership of the exercise in the canonical assigned block", () => {
  const planId = "bulk-pro", source = previous(planId, 1), foreign = "pallof-press";
  block(source).coreExerciseLogs[foreign] = log(foreign, [performed(1)]);
  const context = { planId, cycles: { 1: source }, currentCycleNumber: 2, dayId: "d2", coreBlockId: "core-a", setIndex: 1 };
  assert.deepEqual(core({ ...context, coreExerciseId: foreign }), blank);
  assert.deepEqual(core({ ...context, coreBlockId: "core-b", coreExerciseId: foreign }), blank);
});

test("Main and Core enumerate actual canonical earlier keys, preserving zero and per-field fallback", () => {
  const planId = "bulk-pro";
  const exerciseId = "smith-bench-press";
  for (const [earlier, latest, current] of [[1, 2, 3], [1, 501, 1_000_002]]) {
    const a = previous(planId, earlier), b = previous(planId, latest);
    a.dayLogs.d2.mainExerciseLogs[exerciseId] = { sets: [{ setIndex: 1, weight: "12.50 ", reps: "legacy reps", rir: "2", isDone: true }] };
    b.dayLogs.d2.mainExerciseLogs[exerciseId] = { sets: [{ setIndex: 1, weight: " ", reps: "7", rir: "0", isDone: true }] };
    weightedRows(b)[0] = performed(1, { load: " ", reps: "7" });
    let enumerations = 0;
    const reads = [];
    const cycles = new Proxy({
      [earlier]: a, [latest]: b, [current]: b, [current + 1]: b,
      [`0${latest}`]: b, [`${latest}.0`]: b, "1e0": b, "-1": b, bogus: b,
    }, {
      ownKeys(target) { enumerations += 1; return Reflect.ownKeys(target); },
      get(target, key) {
        reads.push(key);
        assert.ok([String(latest), String(earlier)].includes(key), `Unexpected cycle read: ${String(key)}`);
        return Reflect.get(target, key);
      },
    });
    const context = { planId, cycles, currentCycleNumber: current, dayId: "d2", setIndex: 1 };
    assert.deepEqual(ordinary({ ...context, exerciseId }), { weight: "12.50 ", reps: "7", rir: "0" });
    assert.deepEqual(core({ ...context, coreBlockId: "core-a", coreExerciseId: weighted }),
      { ...blank, load: "12.50 ", reps: "7", rir: "0" });
    assert.equal(available({ ...context, exerciseId, setCount: 3 }), true);
    assert.deepEqual(reads, Array.from({ length: 3 }, () => [String(latest), String(earlier)]).flat());
    assert.equal(enumerations, 3);
    assert.deepEqual(ordinary({ ...context, cycles: {}, exerciseId }), { weight: "", reps: "", rir: "" });
    assert.deepEqual(core({ ...context, cycles: {}, coreBlockId: "core-a", coreExerciseId: weighted }), blank);
    assert.equal(available({ ...context, currentCycleNumber: 1, exerciseId, setCount: 3 }), false);
  }
});
