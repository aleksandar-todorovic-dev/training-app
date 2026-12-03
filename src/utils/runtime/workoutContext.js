import { getDayDetails } from "../../data/dayDetails/index.js";
import { getExerciseById } from "../../data/exercises/index.js";
import { getCoreBlockById, getCoreExerciseById } from "../../data/core/index.js";
import { resolveCycleMethodBinding } from "./advancedMethodContextHelpers.js";
import { getDayMode } from "./dayModeHelpers.js";
import { areAllTrainingDaysFinished, isCompletedTrainingCycle } from "./cycleStatusHelpers.js";

export function getWorkoutDay(plan, cycle, dayId) {
  const dayDetails = plan ? getDayDetails(plan.id, dayId) : null;
  const dayLog = dayDetails ? cycle?.dayLogs[dayId] : undefined;
  const dayMode = dayDetails && cycle ? getDayMode({
    dayId, dayLog, dayOrder: plan.dayOrder, currentDayId: cycle.currentDayId,
    completedAt: cycle.completedAt,
    isCycleComplete: dayId === cycle.currentDayId && Boolean(cycle.completedAt) && isCompletedTrainingCycle(plan, cycle),
  }) : "inactive";
  return { dayDetails, dayLog, dayMode };
}

export function canWorkOnDay(dayMode) {
  return dayMode === "active" || dayMode === "finished";
}

// The provider rotates workoutSession only when it adopts or resets state.
export function getWorkoutAddress(cycle, workoutSession) {
  return { cycleNumber: cycle?.cycleNumber, cycleStartedAt: cycle?.startedAt, workoutSession };
}

export function hasWorkoutAddress(payload, cycle, workoutSession) {
  return Boolean(cycle && Number.isSafeInteger(workoutSession) && workoutSession > 0 && payload.workoutSession === workoutSession &&
    payload.cycleNumber === cycle.cycleNumber && Object.hasOwn(payload, "cycleStartedAt") &&
    payload.cycleStartedAt === cycle.startedAt);
}

const MAIN_FIELDS = ["weight", "reps", "rir"];
const CORE_FIELDS = ["load", "reps", "time", "rir"];

// Keep unambiguous stored work readable, including legacy strings. The full
// scaffold is required to edit an exercise or consider it complete.
function readPrescribedRows(exerciseLog, setCount, fields) {
  const stored = exerciseLog?.sets;
  if (!Number.isSafeInteger(setCount) || setCount < 1 || !Array.isArray(stored)) {
    return { rows: [], ready: false };
  }

  const occurrences = new Map();
  for (const row of stored) {
    const index = row?.setIndex;
    occurrences.set(index, (occurrences.get(index) ?? 0) + 1);
  }
  const rows = stored.filter((row) => {
    const index = row?.setIndex;
    return Number.isSafeInteger(index) && index >= 1 && index <= setCount &&
      occurrences.get(index) === 1 && typeof row.isDone === "boolean" &&
      fields.every((field) => typeof row[field] === "string");
  });
  return {
    rows,
    ready: rows.length === setCount && stored.length === setCount,
  };
}

function ownedLog(map, key, identity) {
  if (!map || !Object.hasOwn(map, key)) return null;
  const log = map[key];
  return log?.[identity] === key ? log : null;
}

export function readMainExercise(cycle, dayDetails, dayLog, exerciseId) {
  if (!cycle || !dayDetails?.exerciseIds.includes(exerciseId)) return null;
  const exercise = getExerciseById(cycle.planId, exerciseId);
  if (!exercise) return null;
  const exerciseLog = dayLog?.dayId === dayDetails.id
    ? ownedLog(dayLog.mainExerciseLogs, exerciseId, "exerciseId") : null;
  const method = resolveCycleMethodBinding({
    planId: cycle.planId, cycle, dayId: dayDetails.id, exerciseId,
  });
  const setCount = method.status === "resolved" ? method.binding.setCount : exercise.setCount;
  const scaffold = readPrescribedRows(exerciseLog, setCount, MAIN_FIELDS);
  return { exercise, exerciseLog, method, setCount, ...scaffold };
}

export function getMainExerciseTarget(cycle, dayDetails, dayLog, exerciseId) {
  const record = readMainExercise(cycle, dayDetails, dayLog, exerciseId);
  return record?.ready ? record : null;
}

export function getAssignedCoreBlock(dayDetails, coreId) {
  return coreId && dayDetails?.coreBlockId === coreId ? getCoreBlockById(coreId) : null;
}

export function getOwnedCoreLog(dayLog, coreBlock) {
  const coreLog = dayLog?.coreBlockLog;
  return coreBlock && coreLog?.coreBlockId === coreBlock.id ? coreLog : null;
}

export function readCoreExercise(coreBlock, coreLog, coreExerciseId) {
  if (!coreBlock?.exerciseIds.includes(coreExerciseId)) return null;
  const exercise = getCoreExerciseById(coreExerciseId);
  if (!exercise) return null;
  const exerciseLog = coreLog?.coreBlockId === coreBlock.id
    ? ownedLog(coreLog.coreExerciseLogs, coreExerciseId, "coreExerciseId") : null;
  return { exercise, exerciseLog, ...readPrescribedRows(exerciseLog, exercise.setCount, CORE_FIELDS) };
}

export function getCoreExerciseTarget(coreBlock, coreLog, coreExerciseId) {
  const record = readCoreExercise(coreBlock, coreLog, coreExerciseId);
  return record?.ready ? record : null;
}

export function canCloseCoreBlock(coreBlock, coreLog) {
  return Boolean(coreLog && coreBlock.exerciseIds.every((id) => getCoreExerciseTarget(coreBlock, coreLog, id)));
}

export function canFinishTrainingDay(plan, cycle, dayId) {
  if (!cycle || cycle.completedAt !== null || cycle.currentDayId !== dayId) return false;
  const { dayDetails, dayLog, dayMode } = getWorkoutDay(plan, cycle, dayId);
  if (dayMode !== "active" || !dayLog || !dayDetails.exerciseIds.length ||
      !dayDetails.exerciseIds.every((id) => getMainExerciseTarget(cycle, dayDetails, dayLog, id))) return false;

  const dayIndex = plan.dayOrder.indexOf(dayId);
  return areAllTrainingDaysFinished(cycle.dayLogs, plan.dayOrder.slice(0, dayIndex)) &&
    plan.dayOrder.slice(dayIndex + 1).every((id) => (cycle.dayLogs[id]?.finishedAt ?? null) === null);
}

export function isCoreFieldApplicable(exercise, field) {
  return field === "rir" || field === exercise.logType || (field === "load" && exercise.tracksLoad === true);
}
