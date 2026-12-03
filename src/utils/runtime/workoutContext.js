import { getDayDetails } from "../../data/dayDetails/index.js";
import { getExerciseById } from "../../data/exercises/index.js";
import { getCoreBlockById, getCoreExerciseById } from "../../data/core/index.js";
import { resolveCycleMethodBinding } from "./advancedMethodContextHelpers.js";
import { getDayMode } from "./dayModeHelpers.js";
import { isCompletedTrainingCycle } from "./cycleStatusHelpers.js";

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

function hasPrescribedRows(log, setCount) {
  if (!Number.isSafeInteger(setCount) || setCount < 1 || !Array.isArray(log?.sets) ||
      log.sets.length !== setCount) return false;
  const indexes = new Set();
  for (const row of log.sets) {
    if (!Number.isSafeInteger(row?.setIndex) || row.setIndex < 1 || row.setIndex > setCount ||
        typeof row.isDone !== "boolean" || indexes.has(row.setIndex)) return false;
    indexes.add(row.setIndex);
  }
  return true;
}

export function getMainExerciseTarget(cycle, dayDetails, dayLog, exerciseId) {
  if (!dayDetails.exerciseIds.includes(exerciseId)) return null;
  const exercise = getExerciseById(cycle.planId, exerciseId);
  if (!exercise) return null;
  const exerciseLog = dayLog?.mainExerciseLogs?.[exerciseId];
  const method = resolveCycleMethodBinding({
    planId: cycle.planId, cycle, dayId: dayDetails.id, exerciseId,
  });
  const setCount = method.status === "resolved" ? method.binding.setCount : exercise.setCount;
  return exerciseLog?.exerciseId === exerciseId && hasPrescribedRows(exerciseLog, setCount)
    ? { exerciseLog, method } : null;
}

export function getAssignedCoreBlock(dayDetails, coreId) {
  return coreId && dayDetails?.coreBlockId === coreId ? getCoreBlockById(coreId) : null;
}

export function getOwnedCoreLog(dayLog, coreBlock) {
  const coreLog = dayLog?.coreBlockLog;
  return coreBlock && coreLog?.coreBlockId === coreBlock.id ? coreLog : null;
}

export function getCoreExerciseTarget(coreBlock, coreLog, coreExerciseId) {
  if (!coreBlock?.exerciseIds.includes(coreExerciseId)) return null;
  const exercise = getCoreExerciseById(coreExerciseId);
  const exerciseLog = coreLog?.coreExerciseLogs?.[coreExerciseId];
  return exercise && exerciseLog?.coreExerciseId === coreExerciseId &&
    hasPrescribedRows(exerciseLog, exercise.setCount) ? { exercise, exerciseLog } : null;
}

export function canCloseCoreBlock(coreBlock, coreLog) {
  return Boolean(coreLog && coreBlock.exerciseIds.every((id) => getCoreExerciseTarget(coreBlock, coreLog, id)));
}

export function isCoreFieldApplicable(exercise, field) {
  return field === "rir" || field === exercise.logType || (field === "load" && exercise.tracksLoad === true);
}
