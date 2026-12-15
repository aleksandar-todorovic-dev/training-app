import { inspectStoredAppState } from "./appStateMigration.js";

const positive = n => Number.isSafeInteger(n) && n > 0;
const identity = id => typeof id === "string" && id.trim() !== "";
const activeFormat = { format: 1, protocol: 1, phase: "active" };
const record = value => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

function requireFormat(condition) {
  if (!condition) throw new Error("Invalid or unsupported workout format");
}

// Compare structured values without JSON coercion or dependence on field order.
export function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) ? !Array.isArray(b) || a.length !== b.length : !record(a) || !record(b)) return false;
  const keys = Reflect.ownKeys(a);
  return keys.length === Reflect.ownKeys(b).length && keys.every(key =>
    Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}

function checked(wrapper) {
  requireFormat(record(wrapper));
  const result = inspectStoredAppState(wrapper, 2);
  requireFormat(result.status === "valid");
  return result.wrapper;
}

// The header retains all V2 fields, replacing each cycle map with exact membership.
function headerOf(wrapper) {
  const progressByPlan = Object.fromEntries(Object.entries(wrapper.state.progressByPlan).map(([id, plan]) =>
    [id, { ...plan, cycles: Object.keys(plan.cycles).map(Number).sort((a, b) => a - b) }]));
  return { ...wrapper, state: { ...wrapper.state, progressByPlan } };
}

export function splitWorkout(wrapper) {
  const copy = checked(wrapper);
  return {
    header: headerOf(copy),
    cycles: Object.values(copy.state.progressByPlan).flatMap(plan => Object.values(plan.cycles)),
  };
}

export function cycleKeys(header) {
  return Object.entries(header.state.progressByPlan).flatMap(([id, plan]) =>
    plan.cycles.map(number => [id, number]));
}

export function joinWorkout(header, cycles) {
  requireFormat(record(header) && record(header.state) && record(header.state.progressByPlan) && Array.isArray(cycles));
  const owners = new Map(Object.entries(header.state.progressByPlan).map(([id, plan]) =>
    [id, { ...plan, cycles: Object.create(null) }]));
  for (const cycle of cycles) {
    const owner = owners.get(cycle.planId);
    requireFormat(owner && positive(cycle.cycleNumber) && !Object.hasOwn(owner.cycles, cycle.cycleNumber));
    owner.cycles[cycle.cycleNumber] = cycle;
  }
  const wrapper = checked({ ...header, state: { ...header.state, progressByPlan: Object.fromEntries(owners) } });
  requireFormat(sameValue(headerOf(wrapper), header));
  return wrapper;
}

const snapshots = new WeakSet();
const attempts = new WeakSet();

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function snapshot(root, wrapper) {
  const result = freeze({ root, wrapper });
  snapshots.add(result);
  return result;
}

export function decodeWorkout(root, cycles) {
  const { installationId, generation, revision, lastWriteId, header } = root;
  requireFormat(identity(installationId) && identity(lastWriteId) && positive(generation) && positive(revision));
  requireFormat(sameValue(root, {
    ...activeFormat, installationId, generation, revision, lastWriteId, header,
  }));
  return snapshot(structuredClone(root), joinWorkout(header, cycles));
}

// Only immutable, previously validated cycles can bypass the V2 validator.
// Check containers before spreading them so accessors/hidden properties cannot disappear.
function fields(value) {
  requireFormat(record(value));
  for (const key of Reflect.ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    requireFormat(typeof key === "string" && property.enumerable && "value" in property);
  }
  return value;
}

function validateChanges(previous, desired) {
  const state = fields(fields(desired).state);
  const plans = fields(state.progressByPlan);
  const fragments = Object.entries(plans).map(([id, plan]) => {
    const old = Object.hasOwn(previous, id) ? previous[id] : null;
    fields(plan);
    requireFormat(positive(plan.currentCycleNumber));
    const cycles = Object.entries(fields(plan.cycles)).filter(([key, cycle]) =>
      !old || !Object.hasOwn(old.cycles, key) || old.cycles[key] !== cycle || key === String(plan.currentCycleNumber));
    return [id, { ...plan, cycles: Object.fromEntries(cycles) }];
  });
  const copy = checked({ ...desired, state: { ...state, progressByPlan: Object.fromEntries(fragments) } });
  const next = copy.state.progressByPlan;
  for (const [id, old] of Object.entries(previous)) {
    requireFormat(Object.hasOwn(next, id));
    for (const [key, cycle] of Object.entries(old.cycles)) {
      requireFormat(Object.hasOwn(plans[id].cycles, key));
      if (!Object.hasOwn(next[id].cycles, key)) next[id].cycles[key] = cycle;
    }
  }
  return copy;
}

// Corrections may change logged work, including adding a delayed Core block.
// Preserve recorded closure times verbatim, including opaque legacy strings.
function checkCorrection(before, cycle) {
  requireFormat(cycle.completedAt === before.completedAt && cycle.currentDayId === before.currentDayId &&
    cycle.startedAt === before.startedAt);
  for (const [id, day] of Object.entries(before.dayLogs)) {
    const next = cycle.dayLogs[id];
    requireFormat(next?.finishedAt === day.finishedAt);
    for (const [key, log] of Object.entries(day.mainExerciseLogs)) {
      requireFormat(next.mainExerciseLogs[key]?.closedAt === log.closedAt);
    }
    if (day.coreBlockLog) {
      requireFormat(next.coreBlockLog?.closedAt === day.coreBlockLog.closedAt);
      for (const [key, log] of Object.entries(day.coreBlockLog.coreExerciseLogs)) {
        requireFormat(next.coreBlockLog.coreExerciseLogs[key]?.closedAt === log.closedAt);
      }
    }
  }
}

// A batch may correct or finish the old current cycle and start successors.
// Never grant write access to an archive by moving the desired pointer.
function differential(previous, next) {
  const changes = [];
  for (const [id, plan] of Object.entries(next)) {
    const old = Object.hasOwn(previous, id) ? previous[id] : null;
    const start = old?.currentCycleNumber ?? 0;
    let added = 0;
    for (const cycle of Object.values(plan.cycles)) {
      const number = cycle.cycleNumber;
      const before = old?.cycles[number];
      if (!before) {
        requireFormat(number > start && number <= plan.currentCycleNumber);
        added++;
      } else if (sameValue(before, cycle)) {
        plan.cycles[number] = before;
        continue;
      } else if (number !== start) {
        throw new Error("Archived cycle changed");
      } else if (before.completedAt !== null) {
        checkCorrection(before, cycle);
      }
      if (number !== plan.currentCycleNumber) requireFormat(identity(cycle.completedAt));
      changes.push({ before, cycle });
    }
    requireFormat(plan.currentCycleNumber === start + added);
    if (old && added) requireFormat(identity(plan.cycles[start].completedAt));
  }
  return changes;
}

// null base means an explicit first write, conditional on all stores being empty.
export function prepareWorkoutWrite(base, desired) {
  requireFormat(base === null || snapshots.has(base));
  const previous = base?.wrapper.state.progressByPlan ?? {};
  const wrapper = base ? validateChanges(previous, desired) : checked(desired);
  const changes = base ? differential(previous, wrapper.state.progressByPlan) :
    Object.values(wrapper.state.progressByPlan).flatMap(plan => Object.values(plan.cycles).map(cycle => ({ cycle })));
  const header = headerOf(wrapper);
  if (base && !changes.length && sameValue(base.root.header, header)) return null;

  const revision = (base?.root.revision ?? 0) + 1;
  const lastWriteId = crypto.randomUUID();
  requireFormat(positive(revision) && lastWriteId !== base?.root.lastWriteId);
  const root = {
    ...activeFormat,
    installationId: base?.root.installationId ?? crypto.randomUUID(),
    generation: base?.root.generation ?? 1, revision, lastWriteId, header,
  };
  const attempt = freeze({ expected: base?.root ?? null, next: snapshot(root, wrapper), changes });
  attempts.add(attempt);
  return attempt;
}

export function assertPrepared(attempt) {
  requireFormat(attempts.has(attempt));
}
