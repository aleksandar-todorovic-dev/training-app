import { getDayDetails } from "../../data/dayDetails/index.js";
import { getPlanById } from "../../data/plans/index.js";
import { getEarlierCycleNumbers } from "./cycleHistoryHelpers.js";
import { getAssignedCoreBlock, getOwnedCoreLog, isCoreFieldApplicable, readCoreExercise } from "./workoutContext.js";

const CORE_CARRY_OVER_FIELDS = ["load", "reps", "time", "rir"];

// Use the same ownership and row rules as the runtime reader. A historical
// exercise can contribute a performed row even if its scaffold is incomplete.
function findCoreCarryOverValues({
  planId,
  cycles,
  currentCycleNumber,
  earlierCycleNumbers = getEarlierCycleNumbers(cycles, currentCycleNumber),
  dayId,
  coreBlockId,
  coreExerciseId,
  setIndex,
}, fields) {
  const values = Object.fromEntries(fields.map((field) => [field, ""]));
  const plan = getPlanById(planId);
  if (!earlierCycleNumbers.length || !plan?.dayOrder.includes(dayId)) return values;
  const block = getAssignedCoreBlock(getDayDetails(planId, dayId), coreBlockId);
  if (!block) return values;

  for (const cycleNumber of earlierCycleNumbers) {
    const cycle = cycles[cycleNumber];
    if (cycle?.planId !== planId || cycle.cycleNumber !== cycleNumber ||
        !cycle.dayLogs || !Object.hasOwn(cycle.dayLogs, dayId)) continue;
    const dayLog = cycle.dayLogs[dayId];
    if (dayLog?.dayId !== dayId) continue;
    const coreLog = getOwnedCoreLog(dayLog, block);
    if (!coreLog) continue;
    const record = readCoreExercise(block, coreLog, coreExerciseId);
    const previousSet = record?.rows.find((row) => row.setIndex === setIndex);
    if (!previousSet?.isDone) continue;

    const applicableFields = fields.filter((field) => isCoreFieldApplicable(record.exercise, field));
    for (const field of applicableFields) {
      if (values[field] === "" && previousSet[field].trim() !== "") values[field] = previousSet[field];
    }
    if (applicableFields.every((field) => values[field] !== "")) break;
  }
  return values;
}

export function getLatestCoreCarryOverFieldValue({ field, ...context }) {
  return CORE_CARRY_OVER_FIELDS.includes(field) ? findCoreCarryOverValues(context, [field])[field] : "";
}

export function buildCoreCarryOverSetValues(context) {
  return findCoreCarryOverValues(context, CORE_CARRY_OVER_FIELDS);
}
