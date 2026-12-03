import { countPerformedSets, getExerciseStatus } from "./exerciseStatusHelpers.js";
import { getAssignedCoreBlock, getOwnedCoreLog, readCoreExercise, readMainExercise } from "./workoutContext.js";

const hasUnexpectedLogs = (map, ids) => Object.keys(map ?? {}).some((id) => !ids.includes(id));

export function getWorkoutEvidence(cycle, dayDetails, dayLog) {
  const mainIds = dayDetails?.exerciseIds ?? [];
  const ownedDay = dayDetails && dayLog?.dayId === dayDetails.id ? dayLog : undefined;
  const main = mainIds.map((id) => readMainExercise(cycle, dayDetails, ownedDay, id));

  const mainUnavailable = dayLog !== undefined && (main.some((record) => !record?.ready) ||
    hasUnexpectedLogs(ownedDay?.mainExerciseLogs, mainIds));
  return { main, mainUnavailable, core: getCoreBlockEvidence(dayDetails, ownedDay) };
}

export function getCoreBlockEvidence(dayDetails, dayLog) {
  const block = getAssignedCoreBlock(dayDetails, dayDetails?.coreBlockId);
  const ownedDay = dayDetails && dayLog?.dayId === dayDetails.id ? dayLog : undefined;
  const log = getOwnedCoreLog(ownedDay, block);
  const ids = block?.exerciseIds ?? [];
  const exercises = ids.map((id) => readCoreExercise(block, log, id));
  const unavailable = (dayLog !== undefined && !ownedDay) ||
    (ownedDay !== undefined && ownedDay.coreBlockLog !== null &&
      (!log || exercises.some((record) => !record?.ready) || hasUnexpectedLogs(log.coreExerciseLogs, ids)));
  return { log, exercises, unavailable };
}

export function getNextMainExercise({ main }, hasDayLog) {
  return hasDayLog ? main.find((record) => record?.ready && !record.exerciseLog.closedAt &&
    getExerciseStatus(record) !== "complete") : main[0];
}

/** Counts only owned, unambiguous prescribed rows. Closure is separate. */
export function getWorkoutProgress({ main, core }) {
  return {
    totalExerciseCount: main.length,
    completedExerciseCount: main.filter((record) => getExerciseStatus(record) === "complete").length,
    performedMainSetCount: main.reduce((total, record) => total + countPerformedSets(record), 0),
    performedCoreSetCount: core.exercises.reduce((total, record) => total + countPerformedSets(record), 0),
  };
}

export function getPerformedSetLabel(count, scope) {
  return `${count} ${scope} ${count === 1 ? "set" : "sets"} performed`;
}

/** Main completion and Core evidence stay separate in closed-day summaries. */
export function getClosedDayPresentation({
  totalExerciseCount,
  completedExerciseCount,
  performedMainSetCount,
  performedCoreSetCount,
}) {
  const isMainComplete =
    totalExerciseCount > 0 && completedExerciseCount === totalExerciseCount;
  const hasMainWork = performedMainSetCount > 0;
  const hasCoreWork = performedCoreSetCount > 0;

  return {
    evidenceState: isMainComplete ? "complete" : hasMainWork ? "partial" : "empty",
    statusLabel: isMainComplete
      ? "Closed · Main complete"
      : hasMainWork
        ? "Closed partial"
        : "Closed",
    statusDetail:
      hasMainWork || hasCoreWork
        ? getPerformedSetLabel(performedMainSetCount, "main")
        : "No sets performed",
    coreDetail: hasCoreWork
      ? getPerformedSetLabel(performedCoreSetCount, "Core")
      : null,
  };
}
