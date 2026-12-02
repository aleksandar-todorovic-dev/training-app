const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasTimestamp = (value) => typeof value === "string" && value.trim() !== "";

/**
 * Checks whether every required training day has been intentionally finished.
 *
 * Runtime note:
 * Cycle completion is based on finished training days, not perfect exercise
 * completion. Partial days are valid if they have finishedAt.
 */
export function areAllTrainingDaysFinished(dayLogs = {}, dayOrder = []) {
  return dayOrder.every((dayId) => {
    const dayLog = dayLogs?.[dayId];
    return dayLog?.dayId === dayId && hasTimestamp(dayLog.finishedAt);
  });
}

// Newly written dates use the application's ISO format. Stored dates can be
// older opaque strings and remain valid closure markers.
export function isNewLifecycleTimestamp(value) {
  if (!hasTimestamp(value) || !Number.isFinite(Date.parse(value))) return false;
  const iso = new Date(value).toISOString();
  return value === iso || value === iso.replace(".000Z", "Z");
}

export function getCurrentLifecycleCycle(plan, progress) {
  const number = progress?.currentCycleNumber;
  if (!plan || !isRecord(progress) || !Number.isSafeInteger(number) || number < 1 ||
      !isRecord(progress.cycles) || !Object.hasOwn(progress.cycles, number)) return null;

  const cycle = progress.cycles[number];
  return isRecord(cycle) && cycle.planId === plan.id && cycle.cycleNumber === number &&
    isRecord(cycle.dayLogs) ? cycle : null;
}

export function isCompletedTrainingCycle(plan, cycle) {
  return Boolean(cycle && cycle.currentDayId === plan.dayOrder.at(-1) &&
    hasTimestamp(cycle.completedAt) && areAllTrainingDaysFinished(cycle.dayLogs, plan.dayOrder));
}

export function getStartableCycleNumber(plan, progressByPlan, expectedCycle) {
  if (!plan || !isRecord(progressByPlan)) return null;
  if (expectedCycle === null) return Object.hasOwn(progressByPlan, plan.id) ? null : 1;

  const progress = progressByPlan[plan.id];
  const cycle = getCurrentLifecycleCycle(plan, progress);
  if (!cycle || cycle !== expectedCycle || !isCompletedTrainingCycle(plan, cycle)) return null;

  const nextNumber = cycle.cycleNumber + 1;
  return Number.isSafeInteger(nextNumber) && !Object.hasOwn(progress.cycles, nextNumber)
    ? nextNumber : null;
}

export function canFinishTrainingDay(plan, cycle, dayId) {
  if (!cycle || cycle.completedAt !== null || cycle.currentDayId !== dayId) return false;
  const dayIndex = plan.dayOrder.indexOf(dayId);
  const dayLog = cycle.dayLogs[dayId];
  if (dayIndex < 0 || dayLog?.dayId !== dayId || dayLog.finishedAt !== null ||
      !isRecord(dayLog.mainExerciseLogs) || Object.keys(dayLog.mainExerciseLogs).length === 0) return false;

  return areAllTrainingDaysFinished(cycle.dayLogs, plan.dayOrder.slice(0, dayIndex)) &&
    plan.dayOrder.slice(dayIndex + 1).every((id) => (cycle.dayLogs[id]?.finishedAt ?? null) === null);
}
