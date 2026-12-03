/**
 * Action names for the app runtime reducer.
 *
 * Runtime note:
 * Keep action names centralized so reducer cases, dispatch calls, and future
 * tests/documentation use the same source of truth.
 * Lifecycle actions carry the expected in-memory cycle record. A first start
 * explicitly carries null because the plan must have no previous progress.
 * Workout edits carry the provider's session and cycle address. Done actions
 * carry the desired boolean so duplicates are harmless.
 */
export const APP_ACTIONS = {
  SELECT_PLAN: "SELECT_PLAN",
  START_PLAN_CYCLE: "START_PLAN_CYCLE",
  ENSURE_DAY_LOG: "ENSURE_DAY_LOG",
  ENSURE_CORE_BLOCK_LOG: "ENSURE_CORE_BLOCK_LOG",
  SET_EXERCISE_SET_DONE: "SET_EXERCISE_SET_DONE",
  SET_CORE_SET_DONE: "SET_CORE_SET_DONE",
  UPDATE_EXERCISE_SET_FIELD: "UPDATE_EXERCISE_SET_FIELD",
  UPDATE_EXERCISE_METHOD: "UPDATE_EXERCISE_METHOD",
  UPDATE_CORE_SET_FIELD: "UPDATE_CORE_SET_FIELD",
  MARK_EXERCISE_CLOSED: "MARK_EXERCISE_CLOSED",
  MARK_CORE_EXERCISE_CLOSED: "MARK_CORE_EXERCISE_CLOSED",
  MARK_CORE_BLOCK_CLOSED: "MARK_CORE_BLOCK_CLOSED",
  FINISH_DAY: "FINISH_DAY",
  RESET_APP_STATE: "RESET_APP_STATE",
};
