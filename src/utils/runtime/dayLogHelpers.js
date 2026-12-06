import { buildInitialExerciseLog } from "./exerciseLogHelpers";
import { getEarlierCycleNumbers } from "./cycleHistoryHelpers.js";

/**
 * Builds the main exercise log map for a day.
 *
 * Runtime note:
 * Logs are keyed by `exerciseId` so required exercise progress can be
 * compared against `dayDetails.exerciseIds`.
 */
export function buildInitialMainExerciseLogs(
  exercises = [],
  carryOverContext = {},
) {
  const { cycles, currentCycleNumber } = carryOverContext;
  const history = { ...carryOverContext, earlierCycleNumbers: getEarlierCycleNumbers(cycles, currentCycleNumber) };
  return exercises.reduce((logs, exercise) => {
    const exerciseLog = buildInitialExerciseLog(exercise, history);

    if (!exerciseLog) {
      return logs;
    }

    return {
      ...logs,
      [exerciseLog.exerciseId]: exerciseLog,
    };
  }, {});
}

/**
 * Creates the initial runtime shell for one training day.
 *
 * Runtime note:
 * Main exercise logs are created separately from core progress because core
 * does not affect the main day completion fraction.
 */
export function buildInitialDayLog(
  dayDetails,
  exercises = [],
  carryOverContext = {},
) {
  if (!dayDetails?.id) {
    return null;
  }

  return {
    dayId: dayDetails.id,
    mainExerciseLogs: buildInitialMainExerciseLogs(exercises, {
      ...carryOverContext,
      dayId: dayDetails.id,
    }),
    coreBlockLog: null,
    finishedAt: null,
  };
}
