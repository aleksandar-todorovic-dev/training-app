import { getBoundPushUpBodyweightRow } from "./advancedMethodHistoryHelpers.js";

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

// First cycle warnings focus on baseline quality; later cycles focus on carry-over quality.
function getWarningType(currentCycleNumber) {
  return currentCycleNumber === 1 ? "baseline" : "carry-over";
}

// Keep the summary shape stable so FinishDaySheet can render warnings safely.
function createEmptySummary(currentCycleNumber) {
  return {
    hasWarnings: false,
    warningType: getWarningType(currentCycleNumber),

    completedSetCount: 0,
    hasNoCompletedSetsWarning: false,
    hasMissingValueWarning: false,

    missingImportantCount: 0,
    missingLoadCount: 0,

    missingMainImportantCount: 0,
    missingCoreImportantCount: 0,
    missingMainLoadCount: 0,
    missingCoreLoadCount: 0,
  };
}

/**
 * Checks checked main/core set rows for missing values before finishing a day.
 *
 * Runtime note:
 * Missing values warn the user, but they do not block Finish day.
 * Set completion remains controlled by isDone.
 */
export function getMissingValueWarningSummary({ evidence, cycle, dayId }) {
  const summary = createEmptySummary(cycle?.cycleNumber ?? 1);

  evidence.main.forEach((record) => {
    if (!record) return;
    const bodyweightRow = getBoundPushUpBodyweightRow({
      planId: cycle?.planId, cycle, dayId, exerciseId: record.exercise.id,
    });
    record.rows.forEach((set) => {
      if (!set.isDone) {
        return;
      }

      summary.completedSetCount += 1;

      if (!hasValue(set.reps)) {
        summary.missingMainImportantCount += 1;
      }

      if (!hasValue(set.rir)) {
        summary.missingMainImportantCount += 1;
      }

      if (set !== bodyweightRow && !hasValue(set.weight)) {
        summary.missingMainLoadCount += 1;
      }
    });
  });

  evidence.core.exercises.forEach((record) => {
    if (!record) return;
    const { exercise } = record;
    record.rows.forEach((set) => {
      if (!set.isDone) {
        return;
      }

      summary.completedSetCount += 1;

      const valueField = exercise.logType === "time" ? "time" : "reps";

      if (!hasValue(set[valueField])) {
        summary.missingCoreImportantCount += 1;
      }

      if (!hasValue(set.rir)) {
        summary.missingCoreImportantCount += 1;
      }

      if (exercise.tracksLoad && !hasValue(set.load)) {
        summary.missingCoreLoadCount += 1;
      }
    });
  });

  summary.missingImportantCount =
    summary.missingMainImportantCount + summary.missingCoreImportantCount;

  summary.missingLoadCount =
    summary.missingMainLoadCount + summary.missingCoreLoadCount;

  summary.hasNoCompletedSetsWarning = summary.completedSetCount === 0;

  summary.hasMissingValueWarning =
    summary.completedSetCount > 0 &&
    (summary.missingImportantCount > 0 || summary.missingLoadCount > 0);

  summary.hasWarnings =
    summary.hasNoCompletedSetsWarning || summary.hasMissingValueWarning;

  return summary;
}
