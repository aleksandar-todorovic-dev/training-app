// Independent action address for fixtures that exercise one loaded workout session.
export const fixtureWorkoutSession = 1;

export function fixtureWorkoutAddress(state, planId) {
  const progress = state.progressByPlan[planId];
  const cycle = progress?.cycles[progress.currentCycleNumber];
  return {
    cycleNumber: cycle?.cycleNumber,
    cycleStartedAt: cycle?.startedAt,
    workoutSession: fixtureWorkoutSession,
  };
}
