import { fixtureWorkoutAddress, fixtureWorkoutSession } from "./workoutRuntimeFixture.js";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createServer } from "vite";
import { Linter } from "eslint";
import { srLatn } from "../src/i18n/sr-Latn.js";
import { createTranslator, englishPlurals, performedSetLabel } from "../src/i18n/translate.js";
import { loadLocale, saveLocale, LOCALE_STORAGE_KEY } from "../src/i18n/localeStorage.js";
import { updateDocumentMetadata } from "../src/i18n/documentMetadata.js";
import { preacherDefinition } from "./preacherMechanicalFixture.js";
import { pushUpDefinition } from "./pushUpMechanicalFixture.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const en = createTranslator("en");
const sr = createTranslator("sr-Latn");
const unchanged = (text) => /^[\d\s≈.×x+%°–—/()-]*(?:(?:s|min|kg)[\d\s≈.×x+%°–—/()-]*)?$/.test(text)
  || /^(?:RIR|Kg|kg|Tempo|Bulk Pro|Cut Pro|Cycle Coach|Core(?: [ABC])?|D[1-6]|English|Srpski|cyclecoach.app@gmail.com)$/.test(text);
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
  };
}

let vite, appReducer, actions, appInitialState, AppStateContext, LocaleContext;
let createAppStatePersistence;
let getPlanById, getDayDetails, getDayDetailsByPlanId, getExercisesForDay;
let getCoreBlockById, getCoreExercisesByIds, getGuideByPlanId, getWarmupById;
const components = {};
after(() => vite?.close());
before(async () => {
  vite = await createServer({ root,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
  const load = (path) => vite.ssrLoadModule(`/src/${path}`);
  [
    { appReducer }, { APP_ACTIONS: actions }, { appInitialState }, { AppStateContext }, { LocaleContext },
    { createAppStatePersistence },
    { getPlanById }, { getDayDetails, getDayDetailsByPlanId }, { getExercisesForDay },
    { getCoreBlockById, getCoreExercisesByIds }, { getGuideByPlanId }, { getWarmupById },
  ] = await Promise.all([
    "state/appReducer.js", "state/appActions.js", "state/appInitialState.js", "state/AppStateContext.js",
    "i18n/LocaleContext.js", "storage/appStateStorage.js", "data/plans/index.js", "data/dayDetails/index.js",
    "data/exercises/index.js", "data/core/index.js", "data/guides/index.js", "data/warmups/index.js",
  ].map(load));
  await Promise.all([
    ...["HomePage", "PlanOverviewPage", "CyclePage", "DayPage", "ExercisePage", "CorePage", "GuidePage", "EndCyclePage", "PublicInfoPage", "NotFoundPage"].map((name) => [name, `pages/${name}.jsx`]),
    ["GuideGroupCard", "components/guide/GuideGroupCard.jsx"],
    ["ExerciseWorkflowCard", "components/exercise/ExerciseWorkflowCard.jsx"],
    ["AdvancedMethodPanel", "components/exercise/AdvancedMethodPanel.jsx"],
    ["WarmupSheet", "components/warmup/WarmupSheet.jsx"],
    ["HelpSheet", "components/common/HelpSheet.jsx"],
    ["FirstStartSafetySheet", "components/system/FirstStartSafetySheet.jsx"],
    ["FinishDaySheet", "components/day/FinishDaySheet.jsx"],
    ["LocaleProvider", "i18n/LocaleProvider.jsx"],
    ["LanguageSelector", "components/system/LanguageSelector.jsx"],
  ].map(async ([name, path]) => { const module = await load(path); components[name] = module.default ?? module[name]; }));
});

test("catalog placeholders, plural forms and training numbers match the English source", () => {
  assert.ok(Object.keys(srLatn).length > 1500);
  for (const [source, translation] of Object.entries(srLatn)) {
    const variants = typeof translation === "string" ? [translation] : Object.values(translation);
    if (typeof translation === "object") assert.deepEqual(Object.keys(translation).sort(), ["few", "one", "other"]);
    for (const text of variants) {
      assert.ok(text.trim(), source);
      assert.deepEqual(placeholders(text), placeholders(source), source);
    }
  }
  // Test prescriptions and instructional numbers, not a translated legal date.
  for (const group of ["support", "exercises", "guides", "plans", "warmups"]) {
    const source = readFileSync(`${root}src/i18n/sr-Latn/${group}.js`, "utf8");
    const catalog = JSON.parse(source.replace(/^export default /, "").replace(/;\s*$/, ""));
    for (const [key, value] of Object.entries(catalog)) {
      assert.deepEqual(value.match(/\d+(?:\.\d+)?/g), key.match(/\d+(?:\.\d+)?/g), key);
    }
  }
});

test("English fallback, interpolation and Serbian one/few/other counts", () => {
  assert.equal(en("Back to home"), "Back to home");
  assert.equal(sr("Back to home"), "Nazad na početnu");
  assert.equal(createTranslator("invalid")("Back to home"), "Back to home");
  assert.equal(sr("Unknown {name}", { name: "value" }), "Unknown value");
  assert.equal(sr("Unknown {name}"), "Unknown {name}");
  assert.equal(sr("{plan} · Cycle {cycle} · {day}", { plan: "Bulk Pro", cycle: 2, day: "D4" }), "Bulk Pro · Ciklus 2 · D4");
  assert.equal(sr("View {value0}", { value0: "Chest & Triceps" }), "Pogledaj Grudi i triceps");
  for (const [count, noun] of [[0,"serija"],[1,"serija"],[2,"serije"],[4,"serije"],[5,"serija"],[11,"serija"],[12,"serija"],[14,"serija"],[21,"serija"],[22,"serije"],[101,"serija"],[111,"serija"],[1.2,"serije"]]) {
    assert.equal(sr("{count} sets", { count }), `${count} ${noun}`);
  }
  for (const key of Object.keys(englishPlurals)) {
    assert.ok(srLatn[key], key);
    for (const count of [0,1,2,5,11,21,22]) assert.doesNotMatch(sr(key, { count }), /\{count\}/);
  }
  assert.equal(performedSetLabel(en, 1), "1 main set performed");
  assert.equal(performedSetLabel(en, 2), "2 main sets performed");
  assert.equal(performedSetLabel(sr, 1), "Odrađena 1 glavna serija");
  assert.equal(performedSetLabel(sr, 2), "Odrađene 2 glavne serije");
  assert.equal(performedSetLabel(sr, 5, "Core"), "Odrađeno 5 Core serija");
});

test("locale storage defaults safely and writes only its separate preference key", () => {
  const store = storage({ "training-app:v1:app-state": "workout bytes", "training-app:v1:safety-acknowledged": "true" });
  assert.equal(loadLocale(store), "en");
  for (const malformed of ["", "sr", "SR-LATN", "null", '{"locale":"sr-Latn"}', "../../", "<script>"]) {
    store.setItem(LOCALE_STORAGE_KEY, malformed);
    assert.equal(loadLocale(store), "en");
  }
  assert.equal(saveLocale("sr-Latn", store), true);
  assert.equal(loadLocale(store), "sr-Latn");
  assert.equal(store.getItem("training-app:v1:app-state"), "workout bytes");
  assert.equal(store.getItem("training-app:v1:safety-acknowledged"), "true");
  const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("quota"); } };
  assert.equal(loadLocale(blocked), "en");
  assert.equal(saveLocale("sr-Latn", blocked), false);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("denied"); } });
    assert.equal(loadLocale(), "en");
    assert.equal(saveLocale("sr-Latn"), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test("document language, description and route metadata update in both languages", () => {
  let description;
  const document = { documentElement: {}, querySelector: () => ({ setAttribute: (name, value) => { description = value; } }) };
  for (const path of ["/", "/privacy", "/preview-terms", "/fitness-safety", "/contact", "/plan/bulk-pro", "/plan/cut-pro/cycle", "/plan/bulk-pro/day/d2", "/plan/bulk-pro/day/d2/exercise/weighted-pull-up", "/plan/cut-pro/day/d2/core/core-a", "/plan/bulk-pro/guide", "/plan/cut-pro/end-cycle", "/missing"]) {
    updateDocumentMetadata("sr-Latn", path, document);
    assert.equal(document.documentElement.lang, "sr-Latn");
    assert.match(document.title, /^Cycle Coach · /);
    assert.match(description, /pomoćnik za strukturisan trening/);
    updateDocumentMetadata("en", path, document);
    assert.equal(document.documentElement.lang, "en");
    assert.match(description, /structured training companion/);
  }
  updateDocumentMetadata("sr-Latn", "/privacy", document);
  assert.equal(document.title, "Cycle Coach · Privatnost");
});

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? sourceFiles(path) : /\.[jt]sx?$/.test(path) ? [path] : [];
  });
}

test("all source data and UI copy have Serbian catalog entries", () => {
  const missing = [];
  const dataFields = new Set(["label","name","title","goal","shortDescription","audience","cycleLabel","intro","coreSystem","keyRules","focus","rirRule","advancedTechniques","subtitle","prescription","cue","tempo","rest","targetRir","progression","advancedTechnique","extraCues","note","notes","paragraphs","bullets","lead","eyebrow","items"]);
  const linter = new Linter();
  const rule = { create: () => ({ Literal(node) {
    const s = node.value;
    if (typeof s !== "string" || unchanged(s) || Object.hasOwn(srLatn, s)) return;
    if (node.parent.type === "ImportDeclaration" || node.parent.type === "Property" && node.parent.key === node) return;
    // Dropset metric keys are reducer fields, not display labels.
    if (s === "loadKg" && currentFile.endsWith("/DropsetMethodPanel.jsx")) return;
    // A runtime own-property check is not user-facing copy.
    if (s === "methodLog" && node.parent.type === "CallExpression" &&
        node.parent.callee.object?.name === "Object" && node.parent.callee.property?.name === "hasOwn" &&
        node.parent.arguments[1] === node) return;
    let field = node.parent;
    while (field && field.type !== "Property") field = field.parent;
    if (currentFile.includes("/data/")) {
      if (dataFields.has(field?.key.name)) missing.push(`${currentFile}:${node.loc.start.line} ${s}`);
    } else {
      if (!/[A-Z]|[a-z] [a-z]/.test(s) || /[#[]/.test(s) || /^(?:flex |grid |relative flex |group |mb-|ml-|p-| x |http:|M\d)/.test(s) || s.includes("prefers-reduced-motion") || ["Escape","Tab","Enter"].includes(s)) return;
      if (node.parent.type === "JSXAttribute" && !["aria-label","title","alt","placeholder"].includes(node.parent.name.name)) return;
      missing.push(`${currentFile}:${node.loc.start.line} ${s}`);
    }
  }, JSXText(node) {
    const text = node.value.replace(/\s+/g, " ").trim();
    if (/[a-z]/i.test(text) && !unchanged(text)) missing.push(`${currentFile}:${node.loc.start.line} raw JSX: ${text}`);
  } }) };
  let currentFile;
  for (const file of [...sourceFiles(`${root}src/data`), ...sourceFiles(`${root}src/pages`), ...sourceFiles(`${root}src/components`)]) {
    if (file.endsWith("index.js")) continue;
    currentFile = file;
    const result = linter.verify(readFileSync(file, "utf8"), [{ files: ["**/*.{js,jsx}"], languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } }, plugins: { coverage: { rules: { copy: rule } } }, rules: { "coverage/copy": "error" } }], { filename: file });
    assert.equal(result.filter((item) => item.fatal).length, 0, file);
  }
  assert.deepEqual(missing, []);
});

function workout(planId) {
  let state = structuredClone(appInitialState);
  const cycle = () => {
    const progress = state.progressByPlan[planId];
    return progress?.cycles[progress.currentCycleNumber] ?? null;
  };
  const send = (type, payload = {}) => {
    state = appReducer(state, { type, payload: {
      planId, expectedCycle: cycle(), ...fixtureWorkoutAddress(state, planId),
      coreBlockId: getDayDetails(planId, payload.dayId)?.coreBlockId, ...payload,
    } }, fixtureWorkoutSession);
  };
  const ensure = (dayId) => {
    send(actions.ENSURE_DAY_LOG, { dayId });
  };
  const closeCycle = () => {
    for (const dayId of getPlanById(planId).dayOrder) {
      ensure(dayId);
      send(actions.FINISH_DAY, { dayId, finishedAt: "2026-11-01T11:00:00Z" });
    }
  };
  send(actions.START_PLAN_CYCLE, { startedAt: "2026-11-01T10:00:00Z" });
  ensure("d1");
  return { state: () => state, send, ensure, cycle, closeCycle };
}
function render(name, state, locale, path = "/", url = "/", props = {}) {
  return renderToStaticMarkup(h(LocaleContext.Provider, { value: { locale, t: createTranslator(locale), setLocale: () => {}, isLocalePersistenceAvailable: true } },
    h(AppStateContext.Provider, { value: { state, dispatch: () => {}, isPersistenceAvailable: true } },
      h(MemoryRouter, { initialEntries: [url] }, h(Routes, null, h(Route, { path, element: h(components[name], props) }))))));
}
function localized(html) {
  assert.doesNotMatch(html.replace(/<[^>]*>/g, " "), /\b(?:Done|Read-only preview|Closed partial|exercises complete|Next exercise|Smith Bench Press|Cycle \d+)\b/);
  assert.doesNotMatch(html, /\{(?:count|value\d+|plan|cycle|day|label|name)\}/);
}

test("finish-day copy does not claim a current save from the previous persistence status in EN/SR", () => {
  for (const locale of ["en", "sr-Latn"]) {
    const t = createTranslator(locale);
    for (const isPersistenceAvailable of [true, false]) {
      const html = render("FinishDaySheet", appInitialState, locale, "/", "/", {
        dayDetails: getDayDetails("bulk-pro", "d1"),
        progress: { performedMainSetCount: 3, completedExerciseCount: 1, totalExerciseCount: 9 },
        isPersistenceAvailable,
      });
      assert.ok(html.includes(escape(t(isPersistenceAvailable
        ? "You can close the day and continue the cycle."
        : "Your latest changes are not saved yet."))));
      assert.ok(!html.includes(escape(t("Your performed work is saved for this day."))));
    }
  }
});

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: Serbian read-only Exercise previews translate set counts`, () => {
    const w = workout(planId);
    const snapshot = JSON.stringify(w.state());
    const day = getDayDetails(planId, "d2");
    const expectedCounts = { 1: "1 serija", 2: "2 serije", 3: "3 serije", 4: "4 serije" };

    for (const exercise of getExercisesForDay(planId, day.exerciseIds)) {
      const html = render("ExercisePage", w.state(), "sr-Latn",
        "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/${planId}/day/d2/exercise/${exercise.id}`);
      assert.ok(html.includes(`>${expectedCounts[exercise.setCount]}</p>`), exercise.id);
      assert.doesNotMatch(html, /\b\d+ sets?\b|<input|aria-pressed=/);
    }

    assert.equal(JSON.stringify(w.state()), snapshot);
    assert.equal(w.cycle().dayLogs.d2, undefined);
  });

  test(`${planId}: both languages cover every day, exercise, Core block, guide group and warm-up`, () => {
    const w = workout(planId);
    const snapshot = JSON.stringify(w.state());
    for (const locale of ["en", "sr-Latn"]) {
      const t = createTranslator(locale);
      const check = (html) => { if (locale === "sr-Latn") localized(html); return html; };
      check(render("HomePage", w.state(), locale));
      check(render("PlanOverviewPage", w.state(), locale, "/plan/:planId", `/plan/${planId}`));
      check(render("CyclePage", w.state(), locale, "/plan/:planId/cycle", `/plan/${planId}/cycle`));
      check(render("GuidePage", w.state(), locale, "/plan/:planId/guide", `/plan/${planId}/guide`));
      for (const day of getDayDetailsByPlanId(planId)) {
        const dayUrl = `/plan/${planId}/day/${day.id}`;
        const dayHtml = check(render("DayPage", w.state(), locale, "/plan/:planId/day/:dayId", dayUrl));
        assert.ok(dayHtml.includes(escape(t(day.name))), day.name);
        for (const exercise of getExercisesForDay(planId, day.exerciseIds)) {
          const html = check(render("ExercisePage", w.state(), locale, "/plan/:planId/day/:dayId/exercise/:exerciseId", `${dayUrl}/exercise/${exercise.id}`));
          assert.ok(html.includes(escape(t(exercise.name))), exercise.name);
          assert.ok(html.includes(escape(t(exercise.cue))), `${locale}: ${exercise.id}`);
        }
        if (day.coreBlockId) check(render("CorePage", w.state(), locale, "/plan/:planId/day/:dayId/core/:coreId", `${dayUrl}/core/${day.coreBlockId}`));
        check(render("WarmupSheet", w.state(), locale, "/", "/", { dayDetails: day, warmup: getWarmupById(planId, day.sessionInfo.warmupId) }));
      }
      for (const group of getGuideByPlanId(planId).groups) {
        const html = check(render("GuideGroupCard", w.state(), locale, "/", "/", { group, groupIndex: 0, groupCount: 4 }));
        for (const topic of group.topics) assert.ok(html.includes(escape(t(topic.title))), topic.id);
      }
    }
    assert.equal(JSON.stringify(w.state()), snapshot);
    assert.deepEqual(Object.keys(w.cycle().dayLogs), ["d1"]);
  });

  test(`${planId}: changing preference preserves active and completed saved records and Cycle 2 references`, () => {
    const w = workout(planId);
    const day = getDayDetails(planId, "d1");
    const exerciseId = day.exerciseIds[0];
    w.send(actions.UPDATE_EXERCISE_SET_FIELD, { dayId: "d1", exerciseId, setIndex: 1, field: "weight", value: "55" });
    w.send(actions.SET_EXERCISE_SET_DONE, { dayId: "d1", exerciseId, setIndex: 1, isDone: true });
    w.send(actions.MARK_EXERCISE_CLOSED, { dayId: "d1", exerciseId, closedAt: "2026-11-01T10:15:00Z" });
    const store = storage();
    const oldWindow = globalThis.window;
    globalThis.window = { localStorage: store, addEventListener() {}, removeEventListener() {} };
    try {
      const persistence = createAppStatePersistence();
      const verify = () => {
        assert.equal(persistence.save(w.state()), true);
        const bytes = store.getItem("training-app:v2:app-state");
        assert.equal(typeof bytes, "string");
        for (const locale of ["sr-Latn", "en", "sr-Latn"]) {
          saveLocale(locale, store);
          render("CyclePage", w.state(), locale, "/plan/:planId/cycle", `/plan/${planId}/cycle`);
          assert.equal(store.getItem("training-app:v2:app-state"), bytes);
          assert.deepEqual(createAppStatePersistence().getSnapshot().state, w.state());
        }
      };
      verify();
      for (const dayId of getPlanById(planId).dayOrder) {
        w.ensure(dayId);
        if (dayId === "d2") {
          const block = getCoreBlockById(getDayDetails(planId, dayId).coreBlockId);
          const coreExercises = getCoreExercisesByIds(block.exerciseIds);
          w.send(actions.ENSURE_CORE_BLOCK_LOG, { dayId, coreBlockId: block.id });
          w.send(actions.SET_CORE_SET_DONE, { dayId, coreExerciseId: coreExercises[0].id, setIndex: 1, isDone: true });
        }
        w.send(actions.FINISH_DAY, { dayId, finishedAt: "2026-11-01T11:00:00Z" });
      }
      verify();
      const completed = JSON.stringify(w.cycle());
      const html = render("EndCyclePage", w.state(), "sr-Latn", "/plan/:planId/end-cycle", `/plan/${planId}/end-cycle`);
      assert.match(html, /Ciklus 1 je zatvoren/);
      localized(html);
      w.send(actions.START_PLAN_CYCLE, { startedAt: "2026-11-02T10:00:00Z" });
      w.ensure("d1");
      verify();
      assert.equal(JSON.stringify(w.state().progressByPlan[planId].cycles[1]), completed);
      const log = w.cycle().dayLogs.d1.mainExerciseLogs[exerciseId];
      assert.equal(log.sets[0].weight, "55");
      assert.equal(log.sets[0].isDone, false);
      assert.equal(log.closedAt, null);
      assert.equal(persistence.resetProgress().mode, "ready");
      assert.equal(store.getItem(LOCALE_STORAGE_KEY), "sr-Latn");
    } finally { globalThis.window = oldWindow; }
  });
}

test("public pages, contextual help, first-start safety and guard screens render bilingually", async () => {
  const { exerciseHelp, advancedTechniqueHelpByType } = await vite.ssrLoadModule("/src/data/contextualHelp/index.js");
  const { publicInfoPages } = await vite.ssrLoadModule("/src/data/publicInfo.js");
  for (const locale of ["en", "sr-Latn"]) {
    const t = createTranslator(locale);
    for (const [pageKey, page] of Object.entries(publicInfoPages)) {
      const html = render("PublicInfoPage", appInitialState, locale, "/", "/", { pageKey });
      assert.ok(html.includes(escape(t(page.title))));
      for (const section of page.sections) for (const text of section.paragraphs ?? []) assert.ok(html.includes(escape(t(text))), text);
      if (locale === "sr-Latn") localized(html);
    }
    for (const help of [exerciseHelp, ...Object.values(advancedTechniqueHelpByType)]) {
      const html = render("HelpSheet", appInitialState, locale, "/", "/", { ...help, isOpen: true });
      assert.ok(html.includes(escape(t(help.title))));
      if (locale === "sr-Latn") localized(html);
    }
    const safety = render("FirstStartSafetySheet", appInitialState, locale, "/", "/", { isOpen: true });
    assert.ok(safety.includes(escape(t("Train with control."))));
    if (locale === "sr-Latn") {
      const safetyText = safety.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
      assert.match(safetyText, /Nastavkom potvrđuješ da imaš najmanje 18 godina i da ti je pružena prilika da pregledaš sadržaj stranica Vežbanje i bezbednost i Uslovi probne verzije\s*\./);
    }
    const guard = render("NotFoundPage", appInitialState, locale);
    assert.ok(guard.includes(escape(t("This training screen does not exist."))));
  }
});


test("provider restores the separate preference and falls back to English when storage is blocked", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    const store = storage({ [LOCALE_STORAGE_KEY]: "sr-Latn" });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
    const html = renderToStaticMarkup(h(components.LocaleProvider, null, h(components.LanguageSelector)));
    assert.match(html, /<label[^>]*>Jezik<\/label>/);
    assert.match(html, /value="sr-Latn"[^>]*selected=""/);
    assert.match(html, /<select[^>]*id="[^"]+"/);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    const fallback = renderToStaticMarkup(h(components.LocaleProvider, null, h(components.LanguageSelector)));
    assert.match(fallback, /<label[^>]*>Language<\/label>/);
    assert.match(fallback, /value="en"[^>]*selected=""/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

for (const planId of ["bulk-pro", "cut-pro"]) {
  test(`${planId}: Serbian partial main and Core-only closed states report only Done sets`, () => {
    const w = workout(planId);
    const dayDetails = getDayDetails(planId, "d1");
    const exerciseId = dayDetails.exerciseIds[0];
    w.send(actions.UPDATE_EXERCISE_SET_FIELD, { dayId: "d1", exerciseId, setIndex: 1, field: "weight", value: "60" });
    let html = render("DayPage", w.state(), "sr-Latn", "/plan/:planId/day/:dayId", `/plan/${planId}/day/d1`);
    assert.match(html, /Odrađeno 0 glavnih serija/);
    w.send(actions.SET_EXERCISE_SET_DONE, { dayId: "d1", exerciseId, setIndex: 1, isDone: true });
    w.send(actions.MARK_EXERCISE_CLOSED, { dayId: "d1", exerciseId, closedAt: "2026-11-01T10:15:00Z" });
    html = render("ExercisePage", w.state(), "sr-Latn", "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/${planId}/day/d1/exercise/${exerciseId}`);
    assert.match(html, /Zatvoreno · Delimično odrađeno/);
    assert.match(html, /Nazad na pregled dana/);
    assert.match(html, /Označi seriju 1 kao neodrađenu/);
    assert.match(html, /Serija 1: težina/);
    assert.match(html, /value="60"/);
    w.send(actions.FINISH_DAY, { dayId: "d1", finishedAt: "2026-11-01T11:00:00Z" });
    w.ensure("d2");
    const day = getDayDetails(planId, "d2");
    const block = getCoreBlockById(day.coreBlockId);
    const exercises = getCoreExercisesByIds(block.exerciseIds);
    w.send(actions.ENSURE_CORE_BLOCK_LOG, { dayId: "d2", coreBlockId: block.id });
    w.send(actions.MARK_CORE_BLOCK_CLOSED, { dayId: "d2", closedAt: "2026-11-01T10:15:00Z" });
    html = render("CorePage", w.state(), "sr-Latn", "/plan/:planId/day/:dayId/core/:coreId", `/plan/${planId}/day/d2/core/${block.id}`);
    assert.match(html, />Zatvoreno</);
    assert.doesNotMatch(html, /Zatvoreno · Delimično odrađeno/);
    w.send(actions.SET_CORE_SET_DONE, { dayId: "d2", coreExerciseId: exercises[0].id, setIndex: 1, isDone: true });
    html = render("CorePage", w.state(), "sr-Latn", "/plan/:planId/day/:dayId/core/:coreId", `/plan/${planId}/day/d2/core/${block.id}`);
    assert.match(html, /Zatvoreno · Delimično odrađeno/);
    assert.match(html, /Nazad na pregled dana/);
    const snapshot = JSON.stringify(w.state());
    html = render("FinishDaySheet", w.state(), "sr-Latn", "/", "/", { dayDetails: day,
      hasCoreBlock: true, progress: { performedMainSetCount: 0, performedCoreSetCount: 1, completedExerciseCount: 0, totalExerciseCount: day.exerciseIds.length } });
    assert.match(html, /Odrađeno 0 glavnih serija/);
    assert.match(html, /Odrađena 1 Core serija/);
    assert.match(html, /Završene glavne vežbe: 0\/9/);
    assert.equal(JSON.stringify(w.state()), snapshot);
    w.send(actions.FINISH_DAY, { dayId: "d2", finishedAt: "2026-11-01T11:00:00Z" });
    html = render("CyclePage", w.state(), "sr-Latn", "/plan/:planId/cycle", `/plan/${planId}/cycle`);
    assert.match(html, /Zatvoreno · Delimično odrađeno · Odrađena 1 glavna serija/);
    assert.match(html, /Zatvoreno · Odrađeno 0 glavnih serija/);
    assert.match(html, /Odrađena 1 Core serija/);
  });
}

for (const [exerciseId, dayId, setIndex, phaseId, field] of [
  ["incline-db-press", "d1", 3, "extra-reps", "reps"],
  ["cable-stretch-fly", "d1", 1, "loaded-stretch", "durationSeconds"],
  ["face-away-cable-curl", "d4", 1, "extra-reps", "reps"],
]) {
  test(`${exerciseId}: method evidence renders truthful EN/SR states on its prescribed row`, () => {
    const w = workout("bulk-pro");
    if (dayId === "d4") {
      for (const day of ["d1", "d2", "d3"]) {
        w.ensure(day); w.send(actions.FINISH_DAY, { dayId: day, finishedAt: "2026-11-01T11:00:00Z" });
      }
      w.ensure(dayId);
    }
    const row = w.cycle().dayLogs[dayId].mainExerciseLogs[exerciseId].sets.find((set) => set.setIndex === setIndex);
    const cases = [
      [undefined, "Not recorded", null],
      [{ choice: "skip", phases: {} }, "Skipped", null],
      [{ choice: "record", phases: { [phaseId]: { execution: "unconfirmed", [field]: "8" } } }, "Not confirmed", null],
      [{ choice: "record", phases: { [phaseId]: { execution: "partial", [field]: "8" } } }, "Partially performed", null],
      [{ choice: "record", phases: { [phaseId]: { execution: "performed", [field]: "0" } } }, "Attempt confirmed", "Below target"],
      [{ choice: "record", phases: { [phaseId]: { execution: "performed", [field]: "" } } }, "Performed", "Required measurement missing"],
      [{ choice: "record", phases: { [phaseId]: { execution: "performed", [field]: "8" } } }, "Performed", null],
    ];
    for (const [record, status, extra] of cases) {
      if (record === undefined) delete row.methodLog; else row.methodLog = record;
      const before = JSON.stringify(w.state());
      for (const locale of ["en", "sr-Latn"]) {
        const t = createTranslator(locale);
        const html = render("ExercisePage", w.state(), locale, "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/bulk-pro/day/${dayId}/exercise/${exerciseId}`);
        assert.equal((html.match(/data-method-set=/g) ?? []).length, 1);
        assert.ok(html.includes(`data-method-set="${setIndex}"`));
        assert.ok(html.includes(escape(t(status))));
        assert.ok(html.includes(escape(t(field === "reps" ? "Extra reps" : "Actual stretch duration (s)"))));
        if (extra) assert.ok(html.includes(escape(t(extra))));
        if (record?.phases[phaseId]?.[field] === "8") assert.ok(!html.includes(escape(t("Required measurement missing"))));
        assert.ok(html.includes('type="radio"'));
        assert.ok(!html.includes("Previous compatible attempt"));
        assert.ok(!html.includes("{set}"));
      }
      assert.equal(JSON.stringify(w.state()), before);
      assert.equal(row.isDone, false);
    }
  });
}

for (const [exerciseId, phaseId, field] of [
  ["incline-db-press", "extra-reps", "reps"],
  ["cable-stretch-fly", "loaded-stretch", "durationSeconds"],
]) {
  test(`${exerciseId}: historical reference localizes one whole attempt independently of today's evidence`, () => {
    const w = workout("bulk-pro");
    const previous = w.cycle().dayLogs.d1.mainExerciseLogs[exerciseId].sets.at(-1);
    Object.assign(previous, { weight: "24", reps: "10", rir: "", isDone: false,
      methodLog: { choice: "record", phases: { [phaseId]: { execution: "performed", [field]: "0" } } } });
    w.closeCycle();
    w.send(actions.START_PLAN_CYCLE, { startedAt: "2026-11-02T10:00:00Z" }); w.ensure("d1");
    const current = w.cycle().dayLogs.d1.mainExerciseLogs[exerciseId].sets.at(-1);
    current.weight = "30";
    for (const record of [undefined, {choice:"skip",phases:{}}, ...["unconfirmed", "partial", "performed"].map((execution) => ({choice:"record",phases:{[phaseId]:{execution,[field]:"8"}}}))]) {
      if (record === undefined) delete current.methodLog; else current.methodLog = record;
      const before = JSON.stringify(w.state());
      for (const locale of ["en", "sr-Latn"]) {
        const t = createTranslator(locale);
        const html = render("ExercisePage", w.state(), locale, "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/bulk-pro/day/d1/exercise/${exerciseId}`);
        const history = html.slice(html.indexOf('data-method-history'));
        assert.ok(history.includes(escape(t("Previous comparable attempt · Cycle {cycle}", {cycle:1}))));
        assert.ok(history.includes(escape(t("Base set not marked performed"))));
        assert.ok(history.includes(escape(t("Method: {status}", {status:"Performed"}))));
        assert.ok(history.includes(escape(t("Below target"))));
        assert.ok(history.includes(field === "reps" ? '>0</dd>' : '>0 s</dd>'));
        assert.ok(!history.includes(escape(t("Required measurement missing"))));
        assert.doesNotMatch(history, /<input|<select|<textarea/);
        assert.ok(!history.includes("{cycle}"));
      }
      assert.equal(JSON.stringify(w.state()), before);
    }
    previous.methodLog.phases[phaseId][field] = "";
    previous.methodLog.phases[phaseId].execution = "partial";
    previous.isDone = true;
    for (const locale of ["en", "sr-Latn"]) {
      const t = createTranslator(locale);
      const html = render("ExercisePage", w.state(), locale, "/plan/:planId/day/:dayId/exercise/:exerciseId", `/plan/bulk-pro/day/d1/exercise/${exerciseId}`);
      const history = html.slice(html.indexOf('data-method-history'));
      assert.ok(history.includes(escape(t("Method: {status}", {status:"Partially performed"}))));
      assert.ok(history.includes(escape(t("Required measurement missing"))));
      assert.ok(history.includes(escape(t("Base set marked performed"))));
    }
  });
}

test("all six educational summaries match source types and only bound exercises show method editors", () => {
  const summaries = {
    'rest-pause':'Rest-pause · exact method available', 'iso-stretch':'Iso stretch · exact timing available',
    dropset:'Dropset · exact method available', cluster:'Cluster set · exact structure available',
    'mechanical-set':'Mechanical set · exact sequence available', 'mechanical-dropset':'Mechanical dropset · exact sequence available',
  };
  const activeExercises = new Set(['incline-db-press','cable-stretch-fly','face-away-cable-curl','assisted-pull-up-cluster',
    'leg-extension','overhead-rope-extension','machine-lateral-raise','leg-press-calf-raise','preacher-curl-mechanical','push-up-mechanical-dropset']);
  const w = workout('bulk-pro'); const seen = new Set();
  let panelPositions = 0;
  for (const day of getDayDetailsByPlanId('bulk-pro')) {
    w.cycle().currentDayId = day.id; w.ensure(day.id);
    for (const exercise of getExercisesForDay('bulk-pro',day.exerciseIds)) {
      const type = exercise.details?.advancedTechniqueType;
      if (!type) continue;
      seen.add(type);
      for (const locale of ['en','sr-Latn']) {
        const t = createTranslator(locale);
        const html = render('ExercisePage',w.state(),locale,'/plan/:planId/day/:dayId/exercise/:exerciseId',`/plan/bulk-pro/day/${day.id}/exercise/${exercise.id}`);
        assert.ok(html.includes(escape(t(summaries[type]))),type);
        assert.ok(html.includes(escape(t('Prescribed method'))));
        assert.equal(html.includes('data-method-set='),activeExercises.has(exercise.id));
        if (locale === 'en') panelPositions += [...html.matchAll(/data-method-set=/g)].length;
        const guidance = locale === 'en' ? 'Record the total weight of added plates on both sides' : 'Beleži ukupnu težinu dodatih ploča sa obe strane';
        assert.equal(html.includes(guidance), exercise.id === 'leg-press-calf-raise');
      }
    }
  }
  assert.deepEqual([...seen].sort(),Object.keys(summaries).sort());
  assert.equal(panelPositions, 11);
  const exercise = getExercisesForDay('bulk-pro',getDayDetails('bulk-pro','d1').exerciseIds)[1];
  for (const type of ['future-method','toString','__proto__']) for (const locale of ['en','sr-Latn']) {
    const html = render('ExerciseWorkflowCard',w.state(),locale,'/','/',{exercise:{...exercise,details:{...exercise.details,advancedTechniqueType:type}}});
    assert.ok(html.includes(escape(createTranslator(locale)('Advanced method · exact sequence available'))));
    assert.doesNotMatch(html,/data-method-set=/);
  }
});

test("unsupported advanced method definitions render a neutral message in both languages", () => {
  for (const locale of ["en", "sr-Latn"]) {
    for (const definition of [
      { type: "future-method" }, { type: "mechanical-dropset" }, { ...preacherDefinition, revision: 2 },
      { ...pushUpDefinition, revision: 2 }, { ...pushUpDefinition, base: { ...pushUpDefinition.base, loadUnit: "kg" } },
    ]) {
      const html = render("AdvancedMethodPanel", appInitialState, locale, "/", "/", { definition });
      assert.ok(html.includes(escape(createTranslator(locale)("Method logging unavailable"))));
      assert.doesNotMatch(html, /data-method-set=|<input|aria-expanded/);
    }
  }
});

test("guides explain separate field references and limit structured method logging to supported panels", () => {
  for (const planId of ['bulk-pro','cut-pro']) {
    const guide = getGuideByPlanId(planId);
    const topics = guide.groups.flatMap((group)=>group.topics);
    const previous = topics.find((topic)=>topic.id==='previous-workouts');
    const logging = topics.find((topic)=>topic.id==='logging-basics');
    assert.match(previous.paragraphs.join(' '),/earlier performed sets.*Each field is carried forward separately and may come from a different cycle/);
    assert.doesNotMatch(previous.paragraphs.join(' '),/Use your last logged/);
    if (planId==='bulk-pro') {
      assert.match(logging.paragraphs.join(' '),/If your cycle has a method logging panel.*If a method has no logging panel/);
      const dropsetGuidance = topics.flatMap((topic) => topic.paragraphs)
        .find((paragraph) => paragraph.startsWith("For an optional last-set dropset"));
      assert.match(dropsetGuidance, /three drops and stop early.*preceding actual load.*load used and reps achieved/);
      assert.match(createTranslator("sr-Latn")(dropsetGuidance), /tri smanjenja.*neposredno prethodno opterećenje/);
    }
    for (const locale of ['en','sr-Latn']) {
      const html = render('GuideGroupCard',appInitialState,locale,'/','/',{group:guide.groups.find((group)=>group.topics.includes(previous)),groupIndex:0,groupCount:guide.groups.length});
      assert.ok(html.includes(escape(createTranslator(locale)(previous.paragraphs[1]))));
      const loggingHtml = render('GuideGroupCard',appInitialState,locale,'/','/',{group:guide.groups.find((group)=>group.topics.includes(logging)),groupIndex:0,groupCount:guide.groups.length});
      for (const paragraph of logging.paragraphs) assert.ok(loggingHtml.includes(escape(createTranslator(locale)(paragraph))));
    }
  }
});

test("method-only closed cycle scopes the EN/SR recap to main/Core evidence", async () => {
  const w = workout('bulk-pro');
  const method = {choice:'record',phases:{'extra-reps':{execution:'performed',reps:'0',restSeconds:''}}};
  w.cycle().dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[2].methodLog = method;
  for (const dayId of ['d1','d2','d3','d4','d5','d6']) {
    w.ensure(dayId); w.send(actions.FINISH_DAY,{dayId,finishedAt:"2026-11-01T11:00:00Z"});
  }
  const {getCycleSummary} = await vite.ssrLoadModule('/src/utils/runtime/cycleSummaryHelpers.js');
  const summary = getCycleSummary({cycle:w.cycle(),dayDetailsList:getDayDetailsByPlanId('bulk-pro')});
  assert.equal(summary.finishedTrainingDaysCount,6);
  assert.equal(summary.loggedMainExercisesCount,0); assert.equal(summary.loggedCoreBlocksCount,0);
  const before = JSON.stringify(w.state());
  for (const locale of ['en','sr-Latn']) {
    const html = render('EndCyclePage',w.state(),locale,'/plan/:planId/end-cycle','/plan/bulk-pro/end-cycle');
    const t=createTranslator(locale);
    assert.ok(html.includes(escape(t('No performed main/Core values in this recap'))));
    assert.ok(html.includes(escape(t('This recap has no values from performed main or Core sets. Earlier valid main-set references may still be available.'))));
    assert.ok(!html.includes('No workout values were logged') && !html.includes('without new workout values'));
  }
  assert.equal(JSON.stringify(w.state()),before);
  w.send(actions.START_PLAN_CYCLE,{startedAt:"2026-11-02T10:00:00Z"});w.ensure('d1');
  const row=w.cycle().dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[2];
  assert.equal(row.methodLog,undefined);assert.equal(row.isDone,false);
  assert.equal(w.state().progressByPlan['bulk-pro'].cycles[1].dayLogs.d1.mainExerciseLogs['incline-db-press'].sets[2].methodLog,method);
});
