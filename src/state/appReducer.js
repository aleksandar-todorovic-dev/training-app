import { APP_ACTIONS } from "./appActions";
import { appInitialState } from "./appInitialState";
import { buildInitialDayLog } from "../utils/runtime/dayLogHelpers";
import { buildInitialCoreBlockLog } from "../utils/runtime/coreLogHelpers";
import {
  canFinishTrainingDay, getCurrentLifecycleCycle, getStartableCycleNumber, isNewLifecycleTimestamp,
} from "../utils/runtime/cycleStatusHelpers";
import { buildCycleMethodBindings } from "../utils/runtime/advancedMethodContextHelpers.js";
import { getApplicableSetIndexes, transitionMethodLog } from "../utils/runtime/advancedMethodHelpers.js";
import { getApplicableMethodRow, getBoundPushUpBodyweightRow } from "../utils/runtime/advancedMethodHistoryHelpers.js";
import {
  isMechanicalMethodType, normalizeAssistanceKg, validateMethodLog,
} from "../utils/runtime/advancedMethodValidation.js";
import {
  canCloseCoreBlock, canWorkOnDay, getAssignedCoreBlock, getCoreExerciseTarget, getMainExerciseTarget,
  getOwnedCoreLog, getWorkoutDay, hasWorkoutAddress, isCoreFieldApplicable,
} from "../utils/runtime/workoutContext.js";
import { sanitizeSetInputValue } from "../utils/runtime/setInputHelpers.js";
import { sanitizeCoreSetInputValue } from "../utils/runtime/coreInputHelpers.js";
import { getExercisesForDay } from "../data/exercises/index.js";
import { getCoreExercisesByIds } from "../data/core/index.js";
import { getPlanById } from "../data/plans/index.js";

const methodChangeFields = {
  "set-choice": ["type", "choice"],
  "set-metric": ["type", "phaseId", "field", "value"],
  "set-execution": ["type", "phaseId", "execution"],
  "set-assistance": ["type", "phaseId", "mode", "kg"],
  "clear-assistance": ["type", "phaseId"],
  "finish-dropset": ["type", "phaseId"],
  "extend-dropset": ["type", "phaseId"],
};

function isRuntimeRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Method actions accept only their declared data fields, including nested edits.
// This also rejects accessors, inherited fields and client-supplied whole logs.
function hasExactMethodFields(value, fields) {
  return isRuntimeRecord(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).length === fields.length && fields.every((field) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, field);
      return descriptor?.enumerable && "value" in descriptor;
    });
}

function replaceDayLog(state, progress, cycle, dayLog) {
  return {
    ...state,
    progressByPlan: {
      ...state.progressByPlan,
      [cycle.planId]: {
        ...progress,
        cycles: {
          ...progress.cycles,
          [cycle.cycleNumber]: {
            ...cycle,
            dayLogs: { ...cycle.dayLogs, [dayLog.dayId]: dayLog },
          },
        },
      },
    },
  };
}

function updateSet(exerciseLog, payload, field, value) {
  const target = exerciseLog.sets.find((row) => row.setIndex === payload.setIndex);
  if (!target || value === null || target[field] === value) return exerciseLog;
  return {
    ...exerciseLog,
    sets: exerciseLog.sets.map((row) => row === target ? { ...row, [field]: value } : row),
  };
}

function closeLog(log, closedAt, dayMode) {
  return dayMode === "active" && log.closedAt === null && isNewLifecycleTimestamp(closedAt)
    ? { ...log, closedAt } : log;
}

function updateMainMethod(exerciseLog, method, cycle, payload) {
  if (typeof payload.cycleStartedAt !== "string" || !payload.cycleStartedAt.trim() ||
      method.status !== "resolved") return exerciseLog;

  const { change, dayId, exerciseId, setIndex } = payload;
  const changeType = isRuntimeRecord(change) ? Object.getOwnPropertyDescriptor(change, "type")?.value : null;
  if (typeof changeType !== "string" || !Object.hasOwn(methodChangeFields, changeType)) return exerciseLog;
  const fields = methodChangeFields[changeType];
  if (!hasExactMethodFields(change, fields) || !fields.every((field) => typeof change[field] === "string") ||
      !getApplicableSetIndexes(method.definition, exerciseLog.sets).includes(setIndex)) return exerciseLog;

  const target = exerciseLog.sets.find((set) => set.setIndex === setIndex);
  if (isMechanicalMethodType(method.definition.type) &&
      getApplicableMethodRow(cycle, method.definition, dayId, exerciseId, setIndex) !== target) return exerciseLog;
  const previous = target.methodLog;
  if ((Object.hasOwn(target, "methodLog") && previous === undefined) ||
      !validateMethodLog(method.definition, previous).valid) return exerciseLog;
  const methodLog = transitionMethodLog(method.definition, previous, change);
  if (methodLog === previous) return exerciseLog;
  // "Same" records the assistance shown when the user confirmed.
  if (changeType === "set-assistance" && change.mode === "same" &&
      normalizeAssistanceKg(target.weight) !== change.kg) return exerciseLog;
  return updateSet(exerciseLog, payload, "methodLog", methodLog);
}

function updateMainExercise(dayLog, context, action) {
  const { cycle, dayDetails, dayMode } = context;
  const { payload, type } = action;
  const { planId, dayId, exerciseId, setIndex, field, value, isDone, closedAt } = payload;
  const target = getMainExerciseTarget(cycle, dayDetails, dayLog, exerciseId);
  if (!target) return dayLog;
  const { exerciseLog, method } = target;

  let next = exerciseLog;
  switch (type) {
    case APP_ACTIONS.UPDATE_EXERCISE_METHOD:
      next = updateMainMethod(exerciseLog, method, cycle, payload);
      break;
    case APP_ACTIONS.UPDATE_EXERCISE_SET_FIELD: {
      if (typeof value !== "string") return dayLog;
      if (field === "weight" &&
          getBoundPushUpBodyweightRow({ planId, cycle, dayId, exerciseId })?.setIndex === setIndex) return dayLog;
      next = updateSet(exerciseLog, payload, field, sanitizeSetInputValue(field, value));
      break;
    }
    case APP_ACTIONS.SET_EXERCISE_SET_DONE:
      if (typeof isDone === "boolean") next = updateSet(exerciseLog, payload, "isDone", isDone);
      break;
    case APP_ACTIONS.MARK_EXERCISE_CLOSED:
      next = closeLog(exerciseLog, closedAt, dayMode);
      break;
  }

  return next === exerciseLog ? dayLog : {
    ...dayLog,
    mainExerciseLogs: { ...dayLog.mainExerciseLogs, [exerciseId]: next },
  };
}

function updateCoreBlock(dayLog, context, action) {
  const { dayDetails, dayMode, carryOver } = context;
  const { payload, type } = action;
  const { coreBlockId, coreExerciseId, field, value, isDone, closedAt } = payload;
  const block = getAssignedCoreBlock(dayDetails, coreBlockId);
  if (!block) return dayLog;

  if (type === APP_ACTIONS.ENSURE_CORE_BLOCK_LOG) {
    if (dayLog.coreBlockLog !== null) return dayLog;
    const exercises = getCoreExercisesByIds(block.exerciseIds);
    if (exercises.length !== block.exerciseIds.length) return dayLog;
    const coreBlockLog = buildInitialCoreBlockLog(block, exercises, carryOver);
    return { ...dayLog, coreBlockLog };
  }

  const coreLog = getOwnedCoreLog(dayLog, block);
  if (!coreLog) return dayLog;
  if (type === APP_ACTIONS.MARK_CORE_BLOCK_CLOSED) {
    if (!canCloseCoreBlock(block, coreLog)) return dayLog;
    const coreBlockLog = closeLog(coreLog, closedAt, dayMode);
    return coreBlockLog === coreLog ? dayLog : { ...dayLog, coreBlockLog };
  }

  const target = getCoreExerciseTarget(block, coreLog, coreExerciseId);
  if (!target) return dayLog;
  const { exercise, exerciseLog } = target;
  let next = exerciseLog;
  switch (type) {
    case APP_ACTIONS.UPDATE_CORE_SET_FIELD:
      if (typeof value === "string" && isCoreFieldApplicable(exercise, field)) {
        next = updateSet(exerciseLog, payload, field, sanitizeCoreSetInputValue(field, value));
      }
      break;
    case APP_ACTIONS.SET_CORE_SET_DONE:
      if (typeof isDone === "boolean") next = updateSet(exerciseLog, payload, "isDone", isDone);
      break;
    case APP_ACTIONS.MARK_CORE_EXERCISE_CLOSED:
      next = closeLog(exerciseLog, closedAt, dayMode);
      break;
  }

  return next === exerciseLog ? dayLog : {
    ...dayLog,
    coreBlockLog: {
      ...coreLog,
      coreExerciseLogs: { ...coreLog.coreExerciseLogs, [coreExerciseId]: next },
    },
  };
}

function reduceWorkoutAction(state, action, workoutSession) {
  const { payload, type } = action;
  // Reject malformed method descriptors before reading any target properties.
  if (!isRuntimeRecord(payload) || (type === APP_ACTIONS.UPDATE_EXERCISE_METHOD &&
      !hasExactMethodFields(payload, [
        "planId", "cycleNumber", "cycleStartedAt", "workoutSession", "dayId", "exerciseId", "setIndex", "change",
      ]))) return state;

  const { planId, dayId } = payload;
  const plan = getPlanById(planId);
  const progress = state.progressByPlan?.[planId];
  const cycle = getCurrentLifecycleCycle(plan, progress);
  if (!hasWorkoutAddress(payload, cycle, workoutSession)) return state;
  const { dayDetails, dayLog, dayMode } = getWorkoutDay(plan, cycle, dayId);
  if (!canWorkOnDay(dayMode)) return state;

  const carryOver = { planId, cycles: progress.cycles, currentCycleNumber: cycle.cycleNumber, dayId };
  if (type === APP_ACTIONS.ENSURE_DAY_LOG) {
    if (dayMode !== "active" || Object.hasOwn(cycle.dayLogs, dayId)) return state;
    const exercises = getExercisesForDay(planId, dayDetails.exerciseIds);
    if (exercises.length !== dayDetails.exerciseIds.length) return state;
    return replaceDayLog(state, progress, cycle, buildInitialDayLog(dayDetails, exercises, carryOver));
  }

  if (!dayLog) return state;
  const context = { cycle, dayDetails, dayMode, carryOver };
  let next;
  switch (type) {
    case APP_ACTIONS.UPDATE_EXERCISE_METHOD:
    case APP_ACTIONS.UPDATE_EXERCISE_SET_FIELD:
    case APP_ACTIONS.SET_EXERCISE_SET_DONE:
    case APP_ACTIONS.MARK_EXERCISE_CLOSED:
      next = updateMainExercise(dayLog, context, action);
      break;
    case APP_ACTIONS.ENSURE_CORE_BLOCK_LOG:
    case APP_ACTIONS.UPDATE_CORE_SET_FIELD:
    case APP_ACTIONS.SET_CORE_SET_DONE:
    case APP_ACTIONS.MARK_CORE_EXERCISE_CLOSED:
    case APP_ACTIONS.MARK_CORE_BLOCK_CLOSED:
      next = updateCoreBlock(dayLog, context, action);
      break;
    default:
      return state;
  }
  return next === dayLog ? state : replaceDayLog(state, progress, cycle, next);
}

/**
 * Main runtime reducer for the local-first MVP.
 *
 * Runtime model:
 * - Set rows are the source of truth for performed work.
 * - Input values describe the work, but never complete a set by themselves.
 * - `closedAt` and `finishedAt` record user intent, not automatic completion.
 * - Day, exercise, and core logs are created lazily so preview routes do not
 *   invent progress.
 * - Cycle completion is based on all required training days having `finishedAt`,
 *   not on perfect exercise completion.
 *
 * Runtime note:
 * The reducer receives the current state and an action, then returns the next
 * state without mutating the existing state object.
 */
export function appReducer(state, action, workoutSession) {
  switch (action.type) {
    // ---------------------------------------------------------------------------
    // Plan / cycle lifecycle
    // ---------------------------------------------------------------------------

    case APP_ACTIONS.RESET_APP_STATE: {
      // Reset only the in-memory runtime state. Storage clearing is handled by the
      // dedicated storage layer before this action is dispatched.
      return appInitialState;
    }

    case APP_ACTIONS.SELECT_PLAN: {
      return {
        ...state,
        selectedPlanId: action.payload.planId,
      };
    }

    case APP_ACTIONS.START_PLAN_CYCLE: {
      const { planId, expectedCycle, startedAt } = action.payload ?? {};
      const plan = getPlanById(planId);
      const progressByPlan = state.progressByPlan;
      const nextCycleNumber = getStartableCycleNumber(plan, progressByPlan, expectedCycle);
      if (nextCycleNumber === null || !isNewLifecycleTimestamp(startedAt)) return state;

      const snapshot = buildCycleMethodBindings({ planId });
      if (snapshot.status !== "ready") return state;
      const existingPlanProgress = progressByPlan[planId];

      // Starting creates only the cycle shell. Day logs are created lazily.
      return {
        ...state,
        selectedPlanId: planId,
        progressByPlan: {
          ...progressByPlan,
          [planId]: {
            ...existingPlanProgress,
            currentCycleNumber: nextCycleNumber,
            cycles: {
              ...existingPlanProgress?.cycles,
              [nextCycleNumber]: {
                planId,
                cycleNumber: nextCycleNumber,
                currentDayId: plan.dayOrder[0],
                dayLogs: {},
                startedAt,
                completedAt: null,
                methodBindings: snapshot.bindings,
              },
            },
          },
        },
      };
    }

    // ---------------------------------------------------------------------------
    // Finish day / cycle completion
    // ---------------------------------------------------------------------------

    case APP_ACTIONS.FINISH_DAY: {
      const { planId, expectedCycle, dayId, finishedAt } = action.payload ?? {};
      const plan = getPlanById(planId);
      const planProgress = state.progressByPlan?.[planId];
      const cycle = getCurrentLifecycleCycle(plan, planProgress);
      if (!cycle || cycle !== expectedCycle || !canFinishTrainingDay(plan, cycle, dayId) ||
          !isNewLifecycleTimestamp(finishedAt)) return state;

      const nextDayId = plan.dayOrder[plan.dayOrder.indexOf(dayId) + 1];

      // Closing records intent without altering execution. The guard requires
      // every prior day to be closed, so closing the last day ends the cycle.
      return {
        ...state,
        progressByPlan: {
          ...state.progressByPlan,
          [planId]: {
            ...planProgress,
            cycles: {
              ...planProgress.cycles,
              [cycle.cycleNumber]: {
                ...cycle,
                currentDayId: nextDayId ?? dayId,
                completedAt: nextDayId ? null : finishedAt,
                dayLogs: {
                  ...cycle.dayLogs,
                  [dayId]: { ...cycle.dayLogs[dayId], finishedAt },
                },
              },
            },
          },
        },
      };
    }

    default:
      return reduceWorkoutAction(state, action, workoutSession);
  }
}
