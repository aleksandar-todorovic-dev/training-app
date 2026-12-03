import { getPlanById } from "../../data/plans/index.js";
import { getBoundPushUpBodyweightRow } from "./advancedMethodHistoryHelpers.js";
import { canWorkOnDay, getWorkoutDay, isCoreFieldApplicable } from "./workoutContext.js";
import { getWorkoutEvidence, getWorkoutProgress } from "./workoutProgressHelpers.js";

const MAIN_FIELDS = ["weight", "reps", "rir"];
const CORE_FIELDS = ["load", "reps", "time", "rir"];

function hasPerformedValues(record, fields) {
  return record?.rows.some((row) => row.isDone && fields.some((field) => row[field].trim() !== "")) ?? false;
}

/** Recap counts useful performed values independently of lifecycle closure. */
export function getCycleSummary({ cycle, dayDetailsList = [] }) {
  const plan = getPlanById(cycle?.planId);
  const summary = {
    finishedTrainingDaysCount: 0,
    totalTrainingDaysCount: dayDetailsList.length,
    loggedMainExercisesCount: 0,
    totalMainExercisesCount: 0,
    partialDaysCount: 0,
    loggedCoreBlocksCount: 0,
    totalCoreBlocksCount: 0,
    unavailableDaysCount: 0,
  };

  for (const { id: dayId, exerciseIds, coreBlockId } of dayDetailsList) {
    summary.totalMainExercisesCount += exerciseIds.length;
    if (coreBlockId) summary.totalCoreBlocksCount += 1;
    const { dayDetails, dayLog, dayMode } = getWorkoutDay(plan, cycle, dayId);
    const evidence = getWorkoutEvidence(cycle, dayDetails, dayLog);
    if (evidence.mainUnavailable || evidence.core.unavailable) summary.unavailableDaysCount += 1;
    if (!canWorkOnDay(dayMode)) continue;

    if (dayMode === "finished") {
      summary.finishedTrainingDaysCount += 1;
      const progress = getWorkoutProgress(evidence);
      if (progress.performedMainSetCount > 0 && progress.completedExerciseCount < progress.totalExerciseCount) {
        summary.partialDaysCount += 1;
      }
    }

    for (const record of evidence.main) {
      if (!record?.rows.length) continue;
      const bodyweightRow = getBoundPushUpBodyweightRow({
        planId: plan.id, cycle, dayId, exerciseId: record.exercise.id,
      });
      if (hasPerformedValues(record, bodyweightRow ? ["reps", "rir"] : MAIN_FIELDS)) {
        summary.loggedMainExercisesCount += 1;
      }
    }

    if (evidence.core.exercises.some((record) => record &&
      hasPerformedValues(record, CORE_FIELDS.filter((field) => isCoreFieldApplicable(record.exercise, field))))) {
      summary.loggedCoreBlocksCount += 1;
    }
  }

  return summary;
}
