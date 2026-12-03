/**
 * Derives how a training day should behave inside the current cycle.
 *
 * Runtime note:
 * Upcoming days are preview-only and should not create current-cycle day logs.
 */
export function getDayMode({ dayId, currentDayId, dayLog, dayOrder = [], completedAt = null, isCycleComplete = false }) {
  const dayIndex = dayOrder.indexOf(dayId);
  const currentIndex = dayOrder.indexOf(currentDayId);

  if (dayIndex === -1 || currentIndex === -1) return "inactive";
  if (dayIndex > currentIndex) return "upcoming";
  if (dayLog !== undefined && dayLog?.dayId !== dayId) return "inactive";

  if (typeof dayLog?.finishedAt === "string" && dayLog.finishedAt.trim()) {
    return dayIndex < currentIndex || isCycleComplete
      ? "finished" : "inactive";
  }

  return dayIndex === currentIndex && completedAt === null &&
    (dayLog === undefined || dayLog.finishedAt === null) ? "active" : "inactive";
}

/**
 * Converts internal day mode values into user-facing Cycle screen labels.
 */
export function getDayModeLabel(dayMode) {
  if (dayMode === "active") {
    return "Current";
  }

  if (dayMode === "finished") {
    return "Finished";
  }

  if (dayMode === "upcoming") {
    return "Upcoming";
  }

  return "Inactive";
}
