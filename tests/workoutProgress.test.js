import { fixtureWorkoutAddress, fixtureWorkoutSession } from "./workoutRuntimeFixture.js";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createServer } from "vite";



// Run with: node tests/workoutProgress.test.js
// Use the existing Vite transform for JSX and extensionless application imports.
// These checks exercise reducers and server-rendered content, not browser effects.
let vite;
let appReducer, actions, appInitialState, AppStateContext;
let getDayDetails, getDayDetailsByPlanId;
let getCoreBlockById, getCoreExercisesByIds, getCycleSummary;
let getMissingValueWarningSummary, getWorkoutEvidence, getWorkoutProgress, getClosedDayPresentation;
let DayPage, ExercisePage, CorePage, CyclePage, FinishDaySheet;
after(() => vite?.close());
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  const load = (path) => vite.ssrLoadModule(`/src/${path}`);
  [
    { appReducer },
    { APP_ACTIONS: actions },
    { appInitialState },
    { AppStateContext },
    { getDayDetails, getDayDetailsByPlanId },
    { getCoreBlockById, getCoreExercisesByIds },
    { getCycleSummary },
    { getMissingValueWarningSummary },
    { getWorkoutEvidence, getWorkoutProgress, getClosedDayPresentation },
    { default: DayPage },
    { default: ExercisePage },
    { default: CorePage },
    { default: CyclePage },
    { default: FinishDaySheet },
  ] = await Promise.all([
    "state/appReducer.js",
    "state/appActions.js",
    "state/appInitialState.js",
    "state/AppStateContext.js",
    "data/dayDetails/index.js",
    "data/core/index.js",
    "utils/runtime/cycleSummaryHelpers.js",
    "utils/runtime/missingValueWarningHelpers.js",
    "utils/runtime/workoutProgressHelpers.js",
    "pages/DayPage.jsx",
    "pages/ExercisePage.jsx",
    "pages/CorePage.jsx",
    "pages/CyclePage.jsx",
    "components/day/FinishDaySheet.jsx",
  ].map(load));
});

function workout(planId, dayId = "d1") {
  let state = structuredClone(appInitialState);
  const cycle = () => {
    const progress = state.progressByPlan[planId];
    return progress?.cycles[progress.currentCycleNumber] ?? null;
  };
  const send = (type, payload = {}) => {
    const addressDay = payload.dayId ?? dayId;
    state = appReducer(state, { type, payload: {
      planId, dayId: addressDay, expectedCycle: cycle(), ...fixtureWorkoutAddress(state, planId),
      coreBlockId: getDayDetails(planId, addressDay)?.coreBlockId, ...payload,
    } }, fixtureWorkoutSession);
  };
  const ensureDay = (id) => {
    send(actions.ENSURE_DAY_LOG, { dayId: id });
  };
  send(actions.START_PLAN_CYCLE, { startedAt: "2026-10-31T10:00:00Z" });
  for (const day of getDayDetailsByPlanId(planId)) {
    ensureDay(day.id);
    if (day.id === dayId) break;
    send(actions.FINISH_DAY, { dayId: day.id, finishedAt: "2026-10-31T10:01:00Z" });
  }
  const details = getDayDetails(planId, dayId);
  const closeCycle = () => {
    for (const day of getDayDetailsByPlanId(planId)) {
      if (cycle().dayLogs[day.id]?.finishedAt) continue;
      ensureDay(day.id);
      send(actions.FINISH_DAY, { dayId: day.id, finishedAt: "2026-10-31T11:00:00Z" });
    }
  };
  const day = () => cycle().dayLogs[dayId];
  const evidence = () => getWorkoutEvidence(cycle(), details, day());
  const progress = () => getWorkoutProgress(evidence());
  const exerciseId = details.exerciseIds[0];
  const toggle = (id = exerciseId, setIndex = 1) =>
    send(actions.SET_EXERCISE_SET_DONE, { exerciseId: id, setIndex, isDone: true });
  const closeDay = () =>
    send(actions.FINISH_DAY, { finishedAt: "2026-10-31T11:00:00Z" });
  const coreBlock = getCoreBlockById(details.coreBlockId);
  const coreExercises = getCoreExercisesByIds(coreBlock?.exerciseIds);
  const ensureCore = () =>
    send(actions.ENSURE_CORE_BLOCK_LOG, { coreBlockId: coreBlock.id });
  const render = (Page, path, url) => renderToStaticMarkup(
    h(AppStateContext.Provider, { value: { state, dispatch: send, isPersistenceAvailable: true } },
      h(MemoryRouter, { initialEntries: [url] },
        h(Routes, null, h(Route, { path, element: h(Page) }))),
    ),
  );
  const renderDay = (id = dayId) => render(DayPage, "/plan/:planId/day/:dayId", `/plan/${planId}/day/${id}`);
  const renderExercise = (id = dayId, ex = exerciseId) => render(ExercisePage,
    "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/${planId}/day/${id}/exercise/${ex}`);
  const renderCore = (id = dayId) => render(CorePage,
    "/plan/:planId/day/:dayId/core/:coreId", `/plan/${planId}/day/${id}/core/${getDayDetails(planId, id).coreBlockId}`);
  const renderCycle = () => render(CyclePage, "/plan/:planId/cycle", `/plan/${planId}/cycle`);
  const renderFinish = () => renderToStaticMarkup(h(FinishDaySheet, {
    dayDetails: details,
    progress: progress(),
    hasCoreBlock: Boolean(coreBlock),
    missingValueWarningSummary: getMissingValueWarningSummary({ evidence: evidence(), cycle: cycle(), dayId }),
  }));
  return { send, ensureDay, cycle, day, details, progress, exerciseId, toggle,
    closeDay, closeCycle, ensureCore, coreExercises, renderDay, renderExercise, renderCore,
    renderCycle, renderFinish, state: () => state };
}

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: partial main work is visible on Day, Finish Day and Cycle`, () => {
    const w = workout(planId);
    w.toggle();
    assert.equal(w.progress().performedMainSetCount, 1);
    assert.equal(w.progress().completedExerciseCount, 0);
    assert.match(w.renderDay(), /1 main set performed/);
    assert.match(w.renderDay(), /0\/8 exercises complete/);
    assert.match(w.renderDay(), /Next · Partial/);
    assert.match(w.renderFinish(), /1 main set performed/);
    assert.match(w.renderFinish(), /0\/8 main exercises complete/);
    assert.match(w.renderFinish(), /Baseline heads-up/);
    w.toggle(w.details.exerciseIds[1]);
    assert.equal(w.progress().performedMainSetCount, 2);
    assert.equal(w.progress().completedExerciseCount, 0);
    assert.match(w.renderFinish(), /2 main sets performed/);
    w.closeDay();
    assert.match(w.renderCycle(), /Closed partial · 2 main sets performed/);
  });

  test(`${planId}: entered values and closing never count as performed work`, () => {
    const w = workout(planId);
    w.send(actions.UPDATE_EXERCISE_SET_FIELD, {
      exerciseId: w.exerciseId, setIndex: 1, field: "weight", value: "50",
    });
    w.send(actions.MARK_EXERCISE_CLOSED, { exerciseId: w.exerciseId, closedAt: "2026-11-01T10:15:00Z" });
    assert.equal(w.progress().performedMainSetCount, 0);
    assert.equal(w.progress().completedExerciseCount, 0);
    assert.match(w.renderDay(), /0 main sets performed/);
    assert.match(w.renderFinish(), /No performed sets yet/);
    assert.match(w.renderExercise(), />Closed</);
    w.closeDay();
    assert.match(w.renderCycle(), /Closed · No sets performed/);
  });

  test(`${planId}: a full exercise counts once and is skipped without explicit close`, () => {
    const w = workout(planId);
    const sets = w.day().mainExerciseLogs[w.exerciseId].sets;
    sets.forEach((set) => w.toggle(w.exerciseId, set.setIndex));
    assert.equal(w.progress().completedExerciseCount, 1);
    assert.equal(w.progress().performedMainSetCount, sets.length);
    assert.equal(w.day().mainExerciseLogs[w.exerciseId].closedAt, null);
    assert.match(w.renderExercise(), />Complete</);
    assert.match(w.renderDay(), /1\/8 exercises complete/);
    assert.equal(
      w.renderDay().match(/href="([^"]+)"[^>]*>Start exercise/)?.[1],
      `/plan/${planId}/day/d1/exercise/${w.details.exerciseIds[1]}`,
    );
    w.closeDay();
    assert.equal(getClosedDayPresentation(w.progress()).statusDetail, `${sets.length} main sets performed`);
  });

  test(`${planId}: reopening a closed partial exercise offers return, not finish`, () => {
    const w = workout(planId);
    w.toggle();
    w.send(actions.MARK_EXERCISE_CLOSED, { exerciseId: w.exerciseId, closedAt: "2026-11-01T10:15:00Z" });
    const before = JSON.stringify(w.state());
    const html = w.renderExercise();
    assert.match(html, /Closed partial/);
    assert.match(html, /Return to day/);
    assert.doesNotMatch(html, /Finish exercise/);
    assert.match(w.renderDay(), /Closed partial/);
    assert.equal(
      w.renderDay().match(/href="([^"]+)"[^>]*>Start exercise/)?.[1],
      `/plan/${planId}/day/d1/exercise/${w.details.exerciseIds[1]}`,
    );
    assert.equal(JSON.stringify(w.state()), before);
  });

  test(`${planId}: fully performed main work is complete even without close timestamps`, () => {
    const w = workout(planId);
    Object.entries(w.day().mainExerciseLogs).forEach(([id, log]) => {
      log.sets.forEach((set) => w.toggle(id, set.setIndex));
    });
    assert.match(w.renderDay(), /All main exercises are complete or closed/);
    assert.match(w.renderCycle(), /Review day/);
    assert.ok(Object.values(w.day().mainExerciseLogs).every((log) => log.closedAt === null));
    w.closeDay();
    assert.match(w.renderCycle(), /Closed · Main complete/);
    assert.equal(getClosedDayPresentation(w.progress()).evidenceState, "complete");
    // Done-only work stays distinct from End Cycle's useful-value criterion.
    const recap = getCycleSummary({ cycle: w.cycle(), dayDetailsList: [w.details] });
    assert.equal(recap.loggedMainExercisesCount, 0);
  });

  test(`${planId}: Core-only work remains separate and is acknowledged after closing`, () => {
    const w = workout(planId, "d2");
    w.ensureCore();
    w.send(actions.SET_CORE_SET_DONE, { coreExerciseId: w.coreExercises[0].id, setIndex: 1, isDone: true });
    w.send(actions.MARK_CORE_BLOCK_CLOSED, { closedAt: "2026-11-01T10:15:00Z" });
    assert.match(w.renderCore(), /Closed partial/);
    assert.match(w.renderCore(), /Return to day/);
    assert.doesNotMatch(w.renderCore(), /Finish core block/);
    assert.equal(w.progress().completedExerciseCount, 0);
    assert.match(w.renderFinish(), /0 main sets performed/);
    assert.match(w.renderFinish(), /1 Core set performed/);
    assert.doesNotMatch(w.renderFinish(), /No performed sets yet/);
    w.closeDay();
    const html = w.renderCycle();
    assert.match(html, /Closed · 0 main sets performed/);
    assert.match(html, /1 Core set performed/);
    assert.match(html, /aria-label="D2[^"]*0 main sets performed, 1 Core set performed"/);
  });

  test(`${planId}: an empty closed day remains valid and honest`, () => {
    const w = workout(planId);
    assert.match(w.renderFinish(), /0 main sets performed/);
    assert.match(w.renderFinish(), /No performed sets yet/);
    w.closeDay();
    assert.equal(w.cycle().currentDayId, "d2");
    assert.match(w.renderCycle(), /Closed · No sets performed/);
  });

  test(`${planId}: Finish Day rejects stale and out-of-order intents without rewriting the first close`, () => {
    const w = workout(planId);
    const finishedAt = "2026-10-31T11:00:00Z";
    const replayTime = "2026-10-31T12:00:00Z";
    const before = w.state();
    w.ensureDay("d2");
    assert.equal(w.state(), before);
    w.cycle().dayLogs.d2 = workout(planId, "d2").day();
    for (const payload of [
      { dayId: "d2", finishedAt },
      { dayId: "unknown", finishedAt },
      { dayId: "d1", finishedAt, expectedCycle: structuredClone(w.cycle()) },
      { dayId: "d1", finishedAt, expectedCycle: undefined },
      ...[null, "", "1", "2026-02-30T11:00:00Z"].map((value) => ({ dayId: "d1", finishedAt: value })),
    ]) {
      w.send(actions.FINISH_DAY, payload);
      assert.equal(w.state(), before);
    }

    w.closeDay();
    const afterD1 = w.state();
    w.send(actions.FINISH_DAY, { expectedCycle: before.progressByPlan[planId].cycles[1], finishedAt: replayTime });
    assert.equal(w.state(), afterD1);
    w.send(actions.FINISH_DAY, { dayId: "d2", finishedAt });
    const afterD2 = w.state();
    w.send(actions.FINISH_DAY, { finishedAt: replayTime });
    assert.equal(w.state(), afterD2);
    assert.equal(w.cycle().currentDayId, "d3");
    assert.equal(w.day().finishedAt, finishedAt);

    w.closeCycle();
    const completed = w.state();
    w.send(actions.FINISH_DAY, { dayId: "d6", finishedAt: replayTime });
    assert.equal(w.state(), completed);
    assert.equal(w.cycle().dayLogs.d6.finishedAt, finishedAt);
    assert.equal(w.cycle().completedAt, finishedAt);
  });

  test(`${planId}: Start Cycle preserves history and refuses occupied or inconsistent progress`, () => {
    const w = workout(planId);
    const startedAt = "2026-11-01T10:00:00Z";
    const before = w.state();
    w.send(actions.START_PLAN_CYCLE, { expectedCycle: null, startedAt });
    w.send(actions.START_PLAN_CYCLE, { startedAt });
    assert.equal(w.state(), before);

    w.toggle();
    w.closeCycle();
    const predecessor = w.cycle();
    const planProgress = w.state().progressByPlan[planId];
    planProgress.extensionMetadata = { note: "fixture" };
    predecessor.extraCycleField = { detail: "fixture" };
    const completed = JSON.stringify(predecessor);
    for (const prepare of [
      (cycle, progress) => { progress.cycles[2] = { ...cycle, cycleNumber: 2 }; },
      (cycle, progress) => { progress.cycles[2] = null; },
      (cycle) => { cycle.dayLogs.d3.finishedAt = null; },
      (cycle) => { cycle.currentDayId = "d5"; },
      (cycle) => { cycle.completedAt = null; },
      (cycle, progress) => {
        const last = Number.MAX_SAFE_INTEGER;
        cycle.cycleNumber = last;
        progress.currentCycleNumber = last;
        progress.cycles = { [last]: cycle };
      },
    ]) {
      const state = structuredClone(w.state());
      const progress = state.progressByPlan[planId];
      const expectedCycle = progress.cycles[1];
      prepare(expectedCycle, progress);
      const serialized = JSON.stringify(state);
      assert.equal(appReducer(state, {
        type: actions.START_PLAN_CYCLE, payload: { planId, expectedCycle, startedAt },
      }), state);
      assert.equal(JSON.stringify(state), serialized);
    }

    w.send(actions.START_PLAN_CYCLE, { startedAt });
    const advanced = w.state();
    const progress = advanced.progressByPlan[planId];
    assert.equal(progress.cycles[1], predecessor);
    assert.equal(JSON.stringify(predecessor), completed);
    assert.equal(progress.extensionMetadata, planProgress.extensionMetadata);
    assert.equal(w.cycle().cycleNumber, 2);
    assert.deepEqual(w.cycle().dayLogs, {});
    assert.equal(Object.keys(w.cycle().methodBindings.exercises).length, planId === "bulk-pro" ? 10 : 0);
    w.send(actions.START_PLAN_CYCLE, { expectedCycle: predecessor, startedAt });
    assert.equal(w.state(), advanced);
  });

  test(`${planId}: Finish Day retains legacy closure markers and rejects replaced or unusable context`, () => {
    const w = workout(planId);
    w.cycle().startedAt = null;
    delete w.cycle().methodBindings;
    const stale = w.cycle();
    const original = w.state();
    const invalidFinish = (state, expectedCycle, dayId = "d1") => appReducer(state, {
      type: actions.FINISH_DAY, payload: { planId, expectedCycle, dayId, finishedAt: "2026-10-31T11:00:00Z" },
    });
    const replacement = structuredClone(original);
    assert.equal(invalidFinish(replacement, stale), replacement);
    for (const prepare of [
      (cycle) => { cycle.dayLogs.d1.mainExerciseLogs = {}; },
      (cycle) => { cycle.currentDayId = "unknown"; },
      (cycle) => { cycle.dayLogs.d1.dayId = "d2"; },
    ]) {
      const state = structuredClone(original);
      const cycle = state.progressByPlan[planId].cycles[1];
      prepare(cycle);
      assert.equal(invalidFinish(state, cycle), state);
    }
    w.closeDay();
    w.day().finishedAt = "legacy-closure-marker";
    w.cycle().dayLogs.d4 = workout(planId, "d4").day();
    w.cycle().dayLogs.d4.finishedAt = "out-of-order-closure";
    w.ensureDay("d2");
    const anomaly = w.state();
    assert.equal(invalidFinish(anomaly, w.cycle(), "d2"), anomaly);
    assert.equal(invalidFinish(anomaly, w.cycle(), "d4"), anomaly);
    assert.equal(w.day().finishedAt, "legacy-closure-marker");
    // Exercise a legitimate legacy snapshot independently of the anomalous one.
    const legacy = workout(planId, "d2");
    legacy.cycle().startedAt = null;
    delete legacy.cycle().methodBindings;
    legacy.cycle().dayLogs.d1.finishedAt = "legacy-closure-marker";
    legacy.closeCycle();
    const predecessor = legacy.cycle();
    legacy.send(actions.START_PLAN_CYCLE, { startedAt: "2026-11-01T10:00:00Z" });
    assert.equal(legacy.cycle().cycleNumber, 2);
    assert.equal(legacy.state().progressByPlan[planId].cycles[1], predecessor);
    assert.equal(predecessor.dayLogs.d1.finishedAt, "legacy-closure-marker");
    assert.equal(predecessor.startedAt, null);
    assert.equal(Object.hasOwn(predecessor, "methodBindings"), false);
  });

  test(`${planId}: finished-day main and Core logs remain editable`, () => {
    const w = workout(planId, "d2");
    w.ensureCore();
    w.toggle();
    w.closeDay();
    const finishedAt = w.day().finishedAt;
    w.send(actions.UPDATE_EXERCISE_SET_FIELD, {
      exerciseId: w.exerciseId, setIndex: 1, field: "weight", value: "60",
    });
    w.send(actions.UPDATE_CORE_SET_FIELD, {
      coreExerciseId: w.coreExercises[0].id, setIndex: 1, field: "rir", value: "2",
    });
    assert.equal(w.day().finishedAt, finishedAt);
    assert.equal(w.cycle().currentDayId, "d3");
    assert.match(w.renderExercise(), /Saved log/);
    assert.match(w.renderExercise(), /value="60"/);
    assert.match(w.renderExercise(), /Return to day/);
    assert.match(w.renderCore(), /Saved log/);
    assert.match(w.renderCore(), /value="2"/);
    assert.match(w.renderCore(), /Return to day/);
    assert.equal(w.progress().performedMainSetCount, 1);
    assert.equal(w.progress().performedCoreSetCount, 0);
  });

  test(`${planId}: upcoming pages render preview content without editable controls`, () => {
    const w = workout(planId);
    const before = JSON.stringify(w.state());
    assert.match(w.renderDay("d2"), /Upcoming training day/);
    const exercise = w.renderExercise("d2", getDayDetails(planId, "d2").exerciseIds[0]);
    const core = w.renderCore("d2");
    for (const html of [exercise, core]) {
      assert.match(html, /Read-only preview/);
      assert.doesNotMatch(html, /<input|aria-pressed=|Finish exercise|Finish core block|Return to day/);
    }
    assert.equal(JSON.stringify(w.state()), before);
    assert.equal(w.cycle().dayLogs.d2, undefined);
  });

  test(`${planId}: cycle advancement and main/Core carry-over keep new sets unchecked`, () => {
    const w = workout(planId, "d2");
    w.ensureCore();
    w.send(actions.UPDATE_EXERCISE_SET_FIELD, {
      exerciseId: w.exerciseId, setIndex: 1, field: "weight", value: "55",
    });
    w.toggle();
    w.send(actions.UPDATE_CORE_SET_FIELD, {
      coreExerciseId: w.coreExercises[0].id, setIndex: 1, field: "rir", value: "2",
    });
    w.send(actions.SET_CORE_SET_DONE, { coreExerciseId: w.coreExercises[0].id, setIndex: 1, isDone: true });
    for (const day of getDayDetailsByPlanId(planId).slice(1)) {
      w.ensureDay(day.id);
      w.send(actions.FINISH_DAY, { dayId: day.id, finishedAt: "2026-10-31T11:00:00Z" });
    }
    assert.equal(w.cycle().completedAt, "2026-10-31T11:00:00Z");
    w.send(actions.START_PLAN_CYCLE, { startedAt: "2026-11-01T10:00:00Z" });
    assert.equal(w.cycle().currentDayId, "d1");
    assert.deepEqual(w.cycle().dayLogs, {});
    w.ensureDay("d1");
    w.send(actions.FINISH_DAY, { dayId: "d1", finishedAt: "2026-10-31T11:00:00Z" });
    w.ensureDay("d2");
    w.ensureCore();
    assert.equal(w.day().mainExerciseLogs[w.exerciseId].sets[0].weight, "55");
    assert.equal(w.day().coreBlockLog.coreExerciseLogs[w.coreExercises[0].id].sets[0].rir, "2");
    assert.equal(w.progress().performedMainSetCount, 0);
    assert.equal(w.progress().performedCoreSetCount, 0);
    assert.equal(w.day().finishedAt, null);
    assert.match(w.renderExercise(), /Previous main-set values/);
  });
}

test("method editors require exact bindings and intact existing runtime context", () => {
  const w = workout("bulk-pro");
  const cycle = w.cycle();
  const log = cycle.dayLogs.d1.mainExerciseLogs["incline-db-press"];
  const valid = structuredClone(cycle);
  const html = () => w.renderExercise("d1", "incline-db-press");
  assert.match(html(), /data-method-set="3"/);
  assert.equal(log.sets.length, 3);
  assert.equal(w.progress().performedMainSetCount, 0);
  assert.doesNotMatch(w.renderExercise("d1", "smith-bench-press"), /data-method-set=/);
  const cut = workout("cut-pro");
  assert.doesNotMatch(cut.renderExercise(), /data-method-set=/);
  const reset = () => { Object.keys(cycle).forEach((key) => delete cycle[key]); Object.assign(cycle, structuredClone(valid)); };
  for (const alter of [
    () => { delete cycle.methodBindings; },
    () => { delete cycle.methodBindings.exercises["incline-db-press"]; },
    () => { cycle.methodBindings.version = 99; },
    () => { cycle.methodBindings.exercises["incline-db-press"].revision = 99; },
    () => { cycle.dayLogs.d1.mainExerciseLogs["incline-db-press"].sets.pop(); },
    () => { cycle.dayLogs.d1.mainExerciseLogs["incline-db-press"].sets[2].methodLog = { choice: "record", phases: { "extra-reps": { execution: "performed", reps: "31" } } }; },
  ]) {
    reset(); alter();
    const before = JSON.stringify(w.state());
    assert.doesNotMatch(html(), /type="radio"|name="restSeconds"/);
    assert.equal(JSON.stringify(w.state()), before);
  }
  reset();
  w.closeDay();
  const closed = w.day().finishedAt;
  assert.equal(closed, "2026-10-31T11:00:00Z");
  assert.match(html(), /type="radio"/);
  assert.match(html(), /Return to day/);
  assert.equal(w.day().finishedAt, closed);
});

test("precreated future finished logs cannot expose any Exercise editing controls", () => {
  const w = workout("bulk-pro");
  w.cycle().dayLogs.d4 = workout("bulk-pro", "d4").day();
  w.cycle().dayLogs.d4.finishedAt = "anomalous-future-finish";
  const before = JSON.stringify(w.state());
  const html = w.renderExercise("d4", "face-away-cable-curl");
  assert.match(html, /Read-only preview/);
  assert.doesNotMatch(html, /<input|aria-pressed=|Finish exercise|Return to day/);
  assert.equal(JSON.stringify(w.state()), before);
});

test("history never grants editing or changes current main/Core progress in an unsupported context", () => {
  const w = workout("bulk-pro");
  w.cycle().dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[2].methodLog = {
    choice:"record", phases:{'extra-reps':{execution:"performed",reps:"3"}},
  };
  w.closeCycle();
  w.send(actions.START_PLAN_CYCLE, {startedAt:"2026-11-01T10:00:00Z"}); w.ensureDay("d1");
  const current = w.cycle();
  const progress = w.progress();
  assert.match(w.renderExercise("d1", "incline-db-press"), /data-method-history/);
  assert.deepEqual(w.progress(), progress);
  const original = structuredClone(current);
  for (const alter of [
    () => { delete current.methodBindings; },
    () => { current.methodBindings.version = 99; },
    () => { current.methodBindings.exercises['incline-db-press'].revision = 99; },
    () => { current.dayLogs.d1.mainExerciseLogs['incline-db-press'].sets.pop(); },
    () => { current.dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[2].methodLog = {choice:'record',phases:{'extra-reps':{execution:'performed',reps:'31'}}}; },
  ]) {
    Object.assign(current, structuredClone(original)); alter();
    const before = JSON.stringify(w.state());
    assert.doesNotMatch(w.renderExercise("d1", "incline-db-press"), /data-method-history|type="radio"/);
    assert.equal(JSON.stringify(w.state()), before);
  }
});

test("ordinary references still combine Cycle 2 KG with Cycle 1 reps/RIR field by field", () => {
  for (const planId of ['bulk-pro','cut-pro']) {
    const w=workout(planId);const id=w.exerciseId;
    const first=w.day().mainExerciseLogs[id].sets[0];
    Object.assign(first,{weight:'20',reps:'10',rir:'2',isDone:true});
    w.closeCycle();
    w.send(actions.START_PLAN_CYCLE,{startedAt:'2026-11-01T10:00:00Z'});w.ensureDay('d1');
    Object.assign(w.day().mainExerciseLogs[id].sets[0],{weight:'25',reps:'',rir:'',isDone:true});
    w.closeCycle();
    const prior=JSON.stringify(w.state().progressByPlan[planId].cycles);
    w.send(actions.START_PLAN_CYCLE,{startedAt:'2026-11-02T10:00:00Z'});w.ensureDay('d1');
    const row=w.day().mainExerciseLogs[id].sets[0];
    assert.deepEqual(row,{setIndex:1,weight:'25',reps:'10',rir:'2',isDone:false});
    assert.equal(w.progress().performedMainSetCount,0);
    assert.match(w.renderExercise(),/Previous main-set values/);
    assert.match(w.renderExercise(),/Reference values may come from different earlier cycles/);
    const cycles=w.state().progressByPlan[planId].cycles;
    assert.deepEqual(JSON.parse(prior),{1:cycles[1],2:cycles[2]});
  }
});

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: Cycle only shows readiness when lifecycle allows finishing the active day`, () => {
    const w = workout(planId, "d2");
    assert.match(w.renderDay(), />Finish day</);
    assert.doesNotMatch(w.renderCycle(), /Ready to finish day/);
    w.toggle();
    assert.match(w.renderDay(), />Finish day</);
    assert.doesNotMatch(w.renderCycle(), /Ready to finish day/);

    for (const { setIndex } of w.day().mainExerciseLogs[w.exerciseId].sets) {
      w.toggle(w.exerciseId, setIndex);
    }
    for (const exerciseId of w.details.exerciseIds.slice(1)) {
      w.send(actions.MARK_EXERCISE_CLOSED, { exerciseId, closedAt: "2026-10-31T10:15:00Z" });
    }
    assert.match(w.renderCycle(), /Ready to finish day/);
    assert.match(w.renderDay(), />Finish day</);

    const { dayLogs } = w.cycle();
    const earlierFinishedAt = dayLogs.d1.finishedAt;
    const assertBlocked = (reason) => {
      const before = w.state();
      const snapshot = JSON.stringify(before);
      w.closeDay();
      assert.equal(w.state(), before, reason);
      assert.match(w.renderDay(), /This day cannot be finished at the saved cycle position/);
      assert.doesNotMatch(w.renderDay(), />Finish day</);
      const cyclePage = w.renderCycle();
      assert.match(cyclePage, /Review day/);
      assert.equal(cyclePage.includes("Ready to finish day"), false, reason);
      assert.equal(JSON.stringify(w.state()), snapshot);
    };

    dayLogs.d1.finishedAt = null;
    assertBlocked("earlier day is still open");
    dayLogs.d1.finishedAt = earlierFinishedAt;

    const later = workout(planId, "d3");
    later.closeDay();
    dayLogs.d3 = later.day();
    assertBlocked("later day is already closed");
    delete dayLogs.d3;

    assert.match(w.renderCycle(), /Ready to finish day/);
    w.closeDay();
    assert.equal(w.cycle().currentDayId, "d3");
  });

  test(`${planId}: R04 counts valid saved sets without completing or opening a damaged Main exercise`, () => {
    const w = workout(planId);
    const log = w.day().mainExerciseLogs[w.exerciseId];
    const [first, second] = log.sets;
    const sibling = w.details.exerciseIds[1];
    first.isDone = true;
    first.reps = "12";
    log.closedAt = "legacy-closure";
    log.sets = [first];
    const snapshot = JSON.stringify(w.state());
    assert.equal(w.progress().performedMainSetCount, 1);
    assert.equal(w.progress().completedExerciseCount, 0);
    assert.match(w.renderDay(), /Workout record unavailable/);
    assert.doesNotMatch(w.renderDay(), />Finish day</);
    assert.match(w.renderExercise(), /Workout record unavailable/);
    assert.doesNotMatch(w.renderExercise(), /<input|aria-pressed=|Finish exercise/);
    assert.match(w.renderExercise("d1", sibling), /<input/);
    assert.match(w.renderCycle(), /Review day/);
    assert.doesNotMatch(w.renderCycle(), /Ready to finish day/);
    const state = w.state();
    w.closeDay();
    assert.equal(w.state(), state);
    assert.equal(JSON.stringify(w.state()), snapshot);

    log.sets = [first, { ...first }, { ...second, isDone: true }, { ...second, setIndex: 99, isDone: true }];
    assert.equal(w.progress().performedMainSetCount, 1);
    assert.equal(w.progress().completedExerciseCount, 0);
    log.exerciseId = sibling;
    assert.equal(w.progress().performedMainSetCount, 0);
  });

  test(`${planId}: R10 only attributed Core rows count in Day, workbench and recap`, () => {
    const w = workout(planId, "d2");
    w.ensureCore();
    const core = w.day().coreBlockLog;
    const [first, sibling] = w.coreExercises;
    const log = core.coreExerciseLogs[first.id];
    const row = log.sets[0];
    Object.assign(row, { isDone: true, load: "42" });
    log.sets = [row, { ...row, setIndex: 99 }];
    core.coreExerciseLogs.foreign = { ...log, coreExerciseId: "foreign", sets: [{ ...row, reps: "12" }] };
    const summarize = () => getCycleSummary({ cycle: w.cycle(), dayDetailsList: getDayDetailsByPlanId(planId) });
    assert.equal(w.progress().performedCoreSetCount, 1);
    assert.equal(summarize().loggedCoreBlocksCount, 0);
    assert.equal(summarize().unavailableDaysCount, 1);
    assert.match(w.renderCore(), /Workout record unavailable/);
    assert.match(w.renderCore(), /1\/9 performed/);
    assert.doesNotMatch(w.renderCore(), /Finish core block/);
    assert.ok(w.renderCore().includes(sibling.name));
    assert.match(w.renderCore(), /<input/);
    const before = w.state();
    w.send(actions.MARK_CORE_BLOCK_CLOSED, { closedAt: "2026-11-01T11:15:00Z" });
    assert.equal(w.state(), before);
    Object.assign(row, { reps: "8" });
    assert.equal(summarize().loggedCoreBlocksCount, 1);
    w.closeDay();
    assert.equal(w.cycle().currentDayId, "d3");
    assert.equal(w.day().coreBlockLog, core);
    assert.match(w.renderCycle(), /Workout record unavailable/);
    assert.match(w.renderCycle(), /1 Core set performed/);
    core.coreBlockId = "core-b";
    assert.equal(w.progress().performedCoreSetCount, 0);
    assert.equal(summarize().loggedCoreBlocksCount, 0);
  });

  test(`${planId}: an unknown day pointer has no dashboard fallback or edit target`, () => {
    const w = workout(planId, "d2");
    w.ensureCore();
    w.cycle().currentDayId = "unknown-day";
    const before = JSON.stringify(w.state());
    const dashboard = w.renderCycle();
    assert.match(dashboard, /Current training day is unavailable/);
    assert.doesNotMatch(dashboard, /aria-current="step"|Start day|Continue day|day\/d1/);
    for (const html of [w.renderDay(), w.renderExercise(), w.renderCore()]) {
      assert.match(html, /Current training day is unavailable/);
      assert.doesNotMatch(html, /<input|aria-pressed=|>Finish day</);
    }
    const original = w.state();
    w.closeDay();
    w.toggle();
    assert.equal(w.state(), original);
    assert.equal(JSON.stringify(w.state()), before);
  });
}
