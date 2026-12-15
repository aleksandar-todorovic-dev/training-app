import { useTranslation } from "../i18n/useTranslation";
import { useNavigate, useParams } from "react-router-dom";

import { useAppState } from "../state/useAppState";
import { APP_ACTIONS } from "../state/appActions";
import AppShell from "../components/layout/AppShell";
import BackControl from "../components/common/BackControl";
import GuardState from "../components/common/GuardState";
import WorkoutRecordNotice from "../components/common/WorkoutRecordNotice";
import { getPlanById } from "../data/plans";
import { getDayDetails } from "../data/dayDetails";
import { getExerciseById } from "../data/exercises";
import ExerciseWorkflowCard from "../components/exercise/ExerciseWorkflowCard";
import { sanitizeSetInputValue } from "../utils/runtime/setInputHelpers";
import { hasCarryOverValuesForExercise } from "../utils/runtime/carryOverHelpers";
import { getCurrentLifecycleCycle, hasKnownCurrentDay } from "../utils/runtime/cycleStatusHelpers";
import { canWorkOnDay, getWorkoutAddress, getWorkoutDay, readMainExercise } from "../utils/runtime/workoutContext";
import { getExerciseStatus } from "../utils/runtime/exerciseStatusHelpers";
import { resolveCycleMethodBinding } from "../utils/runtime/advancedMethodContextHelpers.js";
import { deriveMethodState, getApplicableSetIndexes } from "../utils/runtime/advancedMethodHelpers.js";
import {
  isPreacherMechanicalAddress, isPreacherMechanicalDefinition, isPushUpMechanicalAddress, isValidMethodMetricValue, validateMethodLog,
} from "../utils/runtime/advancedMethodValidation.js";
import { findPreviousCompatibleMethodAttempt, getBoundPushUpBodyweightRow } from "../utils/runtime/advancedMethodHistoryHelpers.js";

/**
 * Builds display-only rows for upcoming exercise previews.
 *
 * Runtime note:
 * These rows are not runtime scaffolding. Real exercise logs are created by
 * the reducer/helper layer from structured metadata such as `setCount`.
 */
function buildStaticExerciseRows(exercise) {
  const setCount =
    Number.isInteger(exercise?.setCount) && exercise.setCount > 0
      ? exercise.setCount
      : 0;

  return Array.from({ length: setCount }, (_, index) => ({
    setNumber: index + 1,
    weight: "—",
    reps: "—",
    rir: "—",
    isDone: false,
  }));
}

function getExerciseState({ dayMode, isSaveUnconfirmed, record, recordUnavailable }) {
  if (recordUnavailable || dayMode === "inactive") {
    return { label: recordUnavailable ? "Unavailable" : "Read-only workout", className: "text-[#AAB2BA]" };
  }
  if (dayMode === "upcoming") {
    return {
      label: "Preview",
      className: "text-[#AAB2BA]",
    };
  }

  if (dayMode === "finished") {
    return {
      label: isSaveUnconfirmed ? "Closed" : "Saved log",
      className: "text-[#79C89A]",
    };
  }

  const status = getExerciseStatus(record);

  if (status === "complete") {
    return {
      label: "Complete",
      className: "text-[#79C89A]",
    };
  }

  if (record?.exerciseLog?.closedAt) {
    return {
      label: status === "partial" ? "Closed partial" : "Closed",
      className: status === "partial" ? "text-[#F1B864]" : "text-[#AAB2BA]",
    };
  }

  if (status === "partial") {
    return {
      label: "In progress",
      className: "text-[#F1B864]",
    };
  }

  return {
    label: "Current exercise",
    className: "text-[#B8F36B]",
  };
}

/**
 * Page-level orchestrator for one exercise workflow.
 *
 * Runtime note:
 * ExercisePage chooses between read-only preview rows and runtime set rows,
 * then delegates all set updates and close intent through reducer actions.
 */
export default function ExercisePage() {
  const { t } = useTranslation();
  const { planId, dayId, exerciseId } = useParams();
  const navigate = useNavigate();
  const { state, dispatch, isSaveUnconfirmed, isWorkoutBlocked, workoutSession } = useAppState();

  const plan = getPlanById(planId);
  const dayDetails = getDayDetails(planId, dayId);
  const exercise = getExerciseById(planId, exerciseId);
  const isExerciseInDay = Boolean(
    dayDetails?.exerciseIds?.includes(exerciseId),
  );

  // Read the current runtime cycle/day/exercise state for this route.
  const planProgress = state.progressByPlan[planId];
  const currentCycleNumber = planProgress?.currentCycleNumber;
  const currentCycle = getCurrentLifecycleCycle(plan, planProgress);
  const { dayLog, dayMode } = getWorkoutDay(plan, currentCycle, dayId);
  const record = readMainExercise(currentCycle, dayDetails, dayLog, exerciseId);
  const exerciseLog = record?.exerciseLog;
  const canEdit = !isWorkoutBlocked && canWorkOnDay(dayMode) && Boolean(record?.ready);
  const isUpcomingPreview = dayMode === "upcoming";
  const needsDayEntryFirst = dayMode === "active" && isExerciseInDay && dayLog === undefined;
  const currentDayUnavailable = currentCycle && !hasKnownCurrentDay(plan, currentCycle);
  const recordUnavailable = !isUpcomingPreview && dayLog !== undefined && !record?.ready;
  const runtimeSets = record?.rows.map((set) => ({
    setNumber: set.setIndex,
    weight: set.weight,
    reps: set.reps,
    rir: set.rir,
    isDone: set.isDone,
  })) ?? [];
  const previewSets = buildStaticExerciseRows(exercise);

  // Upcoming days use static preview rows. Active/finished days use runtime rows.
  const displaySets = isUpcomingPreview ? previewSets : runtimeSets;

  const resolvedMethod = record?.method ?? resolveCycleMethodBinding({ planId, cycle: currentCycle, dayId, exerciseId });
  const methodView = { entries: {}, unavailable: false };
  if (!isUpcomingPreview && isPreacherMechanicalAddress({ planId, dayId, exerciseId })) {
    methodView.preacherBase = resolvedMethod.status === "resolved" && isPreacherMechanicalDefinition(resolvedMethod.definition);
  }
  const canEditMethod = canEdit && typeof currentCycle?.startedAt === "string" &&
    currentCycle.startedAt.trim() !== "";
  const isPushUp = isPushUpMechanicalAddress({ planId, dayId, exerciseId });
  const pushUpRow = !isUpcomingPreview && isPushUp
    ? getBoundPushUpBodyweightRow({ planId, cycle: currentCycle, dayId, exerciseId }) : null;
  if (isPushUp && !isUpcomingPreview) methodView.pushUpBase = Boolean(pushUpRow);
  if (!isUpcomingPreview && resolvedMethod.status === "resolved") {
    const indexes = !record?.ready || (isPushUp && (!canEditMethod || !pushUpRow))
      ? [] : getApplicableSetIndexes(resolvedMethod.definition, record.rows);
    methodView.unavailable = indexes.length === 0;
    methodView.machineAssistance = canEditMethod && indexes.length === 2 &&
      resolvedMethod.definition.definitionId === "bulk-pro/assisted-pull-up-cluster/cluster" &&
      resolvedMethod.definition.revision === 1;
    for (const setIndex of indexes) {
      const row = exerciseLog.sets.find((set) => set.setIndex === setIndex);
      const valid = !(Object.hasOwn(row, "methodLog") && row.methodLog === undefined) &&
        validateMethodLog(resolvedMethod.definition, row.methodLog).valid;
      methodView.entries[setIndex] = {
        definition: resolvedMethod.definition,
        record: row.methodLog,
        derived: deriveMethodState(resolvedMethod.definition, row.methodLog),
        editable: canEditMethod && valid,
        previousAttempt: canEditMethod && valid ? findPreviousCompatibleMethodAttempt({
          cycles: planProgress.cycles, currentCycleNumber, planId, dayId, exerciseId, setIndex,
        }) : null,
      };
    }
  } else if (!isUpcomingPreview) {
    methodView.unavailable = ["invalid", "unresolved"].includes(resolvedMethod.status) ||
      Boolean(Array.isArray(exerciseLog?.sets) && exerciseLog.sets.some((row) => row && Object.hasOwn(row, "methodLog")));
  }
  // Presentation resets only when the addressed workout changes, never on input or locale.
  methodView.key = JSON.stringify([workoutSession, planId, currentCycleNumber, currentCycle?.startedAt, dayId, exerciseId]);

  function handleMethodChange(setIndex, change) {
    if (!methodView.entries[setIndex]?.editable) return;
    if (change.type === "set-metric" && !isValidMethodMetricValue(change.field, change.value)) return;
    dispatch({
      type: APP_ACTIONS.UPDATE_EXERCISE_METHOD,
      payload: { planId, dayId, exerciseId, ...getWorkoutAddress(currentCycle, workoutSession), setIndex, change },
    });
  }

  // Previous-values UI must reflect historical carry-over availability only.
  // Today's editable rows are intentionally ignored so typing new values does not
  // turn the message into "Previous values available".
  const hasPreviousValues =
    !isUpcomingPreview &&
    hasCarryOverValuesForExercise({
      planId,
      cycles: planProgress?.cycles,
      currentCycleNumber,
      dayId: dayDetails?.id,
      exerciseId,
      setCount: exercise?.setCount,
    });

  // Handler guards are a safety boundary: upcoming previews may render the
  // target structure, but they must not dispatch runtime updates.
  function handleToggleSetDone(setNumber, isDone) {
    if (!canEdit) {
      return;
    }

    dispatch({
      type: APP_ACTIONS.SET_EXERCISE_SET_DONE,
      payload: {
        planId,
        dayId,
        exerciseId,
        ...getWorkoutAddress(currentCycle, workoutSession),
        setIndex: setNumber,
        isDone,
      },
    });
  }

  // Update one editable value on one prescribed runtime set row.
  function handleUpdateSetField(setNumber, field, value) {
    if (!canEdit) {
      return;
    }

    const sanitizedValue = sanitizeSetInputValue(field, value);

    if (sanitizedValue === null) {
      return;
    }

    dispatch({
      type: APP_ACTIONS.UPDATE_EXERCISE_SET_FIELD,
      payload: {
        planId,
        dayId,
        exerciseId,
        ...getWorkoutAddress(currentCycle, workoutSession),
        setIndex: setNumber,
        field,
        value: sanitizedValue,
      },
    });
  }

  // Edits are autosaved. Reviewing a closed workflow only navigates back.
  function handleCloseExercise() {
    if (!canEdit) {
      return;
    }

    if (dayMode !== "finished" && !exerciseLog?.closedAt) {
      dispatch({
        type: APP_ACTIONS.MARK_EXERCISE_CLOSED,
        payload: {
          planId,
          dayId,
          exerciseId,
          ...getWorkoutAddress(currentCycle, workoutSession),
          closedAt: new Date().toISOString(),
        },
      });
    }

    navigate(`/plan/${planId}/day/${dayId}`);
  }

  if (!plan || !dayDetails || !exercise || !isExerciseInDay) {
    const fallbackTo = plan ? `/plan/${planId}/cycle` : "/";
    const fallbackLabel = plan ? "Return to cycle" : "Back to home";
    const context = plan
      ? `${plan.name}${dayDetails ? ` · ${dayDetails.label}` : ""}`
      : null;

    return (
      <GuardState
        eyebrow={t("Exercise unavailable")}
        context={context}
        title={t("This exercise could not be loaded.")}
        description={t("The exercise does not belong to this training day, or its source data is unavailable. Return to a valid workout position.")}
        primaryTo={fallbackTo}
        primaryLabel={t(fallbackLabel)}
      />
    );
  }

  if (!currentCycle) {
    return (
      <GuardState
        backTo="/"
        backLabel={t("Back to home")}
        eyebrow={t("Exercise checkpoint")}
        context={`${plan.name} · ${dayDetails.label}`}
        title={t("Start a cycle first.")}
        description={t("Exercise logging becomes available after you explicitly start the plan cycle from Plan Overview.")}
        primaryTo={`/plan/${planId}`}
        primaryLabel={t("Go to plan overview")}
      />
    );
  }

  if (needsDayEntryFirst) {
    return (
      <GuardState
        eyebrow={t("Exercise checkpoint")}
        context={`${plan.name} · ${dayDetails.label}`}
        title={t("Open the day first.")}
        description={t("Enter the current day before opening its exercise log. This keeps runtime creation inside the valid workout flow.")}
        backTo={`/plan/${planId}/cycle`}
        backLabel={t("Back to cycle")}
        primaryTo={`/plan/${planId}/day/${dayId}`}
        primaryLabel={t("Go to day")}
      />
    );
  }

  const exerciseState = getExerciseState({ dayMode, isSaveUnconfirmed, record, recordUnavailable });

  return (
    <AppShell>
      <div className="space-y-5">
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <BackControl to={`/plan/${planId}/day/${dayId}`} className="shrink-0">{t("Back to day")}</BackControl>

            <p className="min-w-0 truncate text-right text-xs font-medium text-[#77818B]">{t("{plan} · Cycle {cycle} · {day}", { plan: plan.name, cycle: currentCycleNumber ?? 1, day: dayDetails.label })}</p>
          </div>

          <div className="border-b border-[#2A3138] pb-5">
            <p
              className={`text-[0.68rem] font-semibold uppercase tracking-[0.14em] ${exerciseState.className}`}
            >
              {t(exerciseState.label)}
            </p>

            <h1 className="mt-2 max-w-[20ch] text-[2rem] font-semibold leading-[1.06] tracking-[-0.045em] text-[#F3F5F1]">
              {t(exercise.name)}
            </h1>

            <p className="mt-2 max-w-[34rem] text-sm leading-6 text-[#AAB2BA]">
              {t(exercise.subtitle)}
            </p>
          </div>
        </header>

        {currentDayUnavailable || recordUnavailable ? (
          <WorkoutRecordNotice currentDayUnavailable={currentDayUnavailable} />
        ) : null}

        <ExerciseWorkflowCard
          exercise={exercise}
          sets={displaySets}
          isReadOnly={!canEdit}
          recordUnavailable={recordUnavailable || currentDayUnavailable}
          prescribedSetCount={record?.setCount ?? exercise.setCount}
          hasPreviousValues={hasPreviousValues}
          dayMode={dayMode}
          isSaveUnconfirmed={isSaveUnconfirmed}
          isClosed={Boolean(exerciseLog?.closedAt)}
          onToggleSetDone={handleToggleSetDone}
          onUpdateSetField={handleUpdateSetField}
          onCloseExercise={handleCloseExercise}
          methodView={methodView}
          onMethodChange={handleMethodChange}
        />
      </div>
    </AppShell>
  );
}
