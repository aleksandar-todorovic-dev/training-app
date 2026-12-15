import { useTranslation } from "../i18n/useTranslation";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { APP_ACTIONS } from "../state/appActions";
import { useAppState } from "../state/useAppState";
import AppShell from "../components/layout/AppShell";
import BackControl from "../components/common/BackControl";
import GuardState from "../components/common/GuardState";
import WorkoutRecordNotice from "../components/common/WorkoutRecordNotice";
import { getPlanById } from "../data/plans";
import { getDayDetails } from "../data/dayDetails";
import CoreWorkflowCard from "../components/core/CoreWorkflowCard";
import { sanitizeCoreSetInputValue } from "../utils/runtime/coreInputHelpers";
import { getCurrentLifecycleCycle, hasKnownCurrentDay } from "../utils/runtime/cycleStatusHelpers";
import {
  canCloseCoreBlock, canWorkOnDay, getAssignedCoreBlock, getWorkoutAddress, getWorkoutDay,
} from "../utils/runtime/workoutContext";
import { getCoreBlockStatus } from "../utils/runtime/coreStatusHelpers";
import { getCoreBlockEvidence } from "../utils/runtime/workoutProgressHelpers";

function getCorePageState({ dayMode, isSaveUnconfirmed, core }) {
  if (core.unavailable || dayMode === "inactive") {
    return { label: core.unavailable ? "Unavailable" : "Read-only workout", className: "text-[#AAB2BA]" };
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

  const coreStatus = getCoreBlockStatus(core);

  if (core.log?.closedAt) {
    if (coreStatus === "complete") {
      return {
        label: "Complete",
        className: "text-[#79C89A]",
      };
    }

    if (coreStatus === "partial") {
      return {
        label: "Closed partial",
        className: "text-[#F1B864]",
      };
    }

    return {
      label: "Closed",
      className: "text-[#AAB2BA]",
    };
  }

  if (coreStatus === "complete") {
    return {
      label: "Complete",
      className: "text-[#79C89A]",
    };
  }

  if (coreStatus === "partial") {
    return {
      label: "In progress",
      className: "text-[#F1B864]",
    };
  }

  return {
    label: "Flexible support",
    className: "text-[#A7A2D8]",
  };
}

/**
 * Page-level orchestrator for one core block workflow.
 *
 * Runtime note:
 * CorePage resolves route/static data, reads the current cycle core log, lazily
 * ensures the core block log for active days, and delegates row updates to the
 * reducer through intent handlers.
 */
export default function CorePage() {
  const { t } = useTranslation();
  const { planId, dayId, coreId } = useParams();
  const navigate = useNavigate();
  const { state, dispatch, isSaveUnconfirmed, isWorkoutBlocked, workoutSession } = useAppState();

  const plan = getPlanById(planId);
  const dayDetails = getDayDetails(planId, dayId);
  const coreBlock = getAssignedCoreBlock(dayDetails, coreId);

  const planProgress = state.progressByPlan[planId];
  const currentCycleNumber = planProgress?.currentCycleNumber;
  const currentCycle = getCurrentLifecycleCycle(plan, planProgress);
  const { dayLog, dayMode } = getWorkoutDay(plan, currentCycle, dayId);
  const core = getCoreBlockEvidence(dayDetails, dayMode === "upcoming" ? undefined : dayLog);
  const coreBlockLog = core.log;
  const currentDayUnavailable = currentCycle && !hasKnownCurrentDay(plan, currentCycle);
  const canWork = !isWorkoutBlocked && canWorkOnDay(dayMode) && Boolean(coreBlock);
  const isReadOnly = !canWork || !coreBlockLog;
  const canCloseBlock = canCloseCoreBlock(coreBlock, coreBlockLog);
  const needsDayEntryFirst = dayMode === "active" && Boolean(coreBlock) && !dayLog;

  useEffect(() => {
    if (!canWork || dayLog?.coreBlockLog !== null) return;
    dispatch({
      type: APP_ACTIONS.ENSURE_CORE_BLOCK_LOG,
      payload: { planId, dayId, coreBlockId: coreId, ...getWorkoutAddress(currentCycle, workoutSession) },
    });
  }, [dispatch, planId, dayId, coreId, canWork, dayLog, currentCycle, workoutSession]);

  function canEditExercise(coreExerciseId) {
    return !isReadOnly && core.exercises.some((record) => record?.exercise.id === coreExerciseId && record.ready);
  }

  function handleToggleCoreSetDone(coreExerciseId, setNumber, isDone) {
    if (!canEditExercise(coreExerciseId)) return;
    dispatch({
      type: APP_ACTIONS.SET_CORE_SET_DONE,
      payload: {
        planId, dayId, coreBlockId: coreId, coreExerciseId,
        ...getWorkoutAddress(currentCycle, workoutSession),
        setIndex: setNumber, isDone,
      },
    });
  }

  function handleUpdateCoreSetField(coreExerciseId, setNumber, field, value) {
    if (!canEditExercise(coreExerciseId)) return;
    const sanitizedValue = sanitizeCoreSetInputValue(field, value);
    if (sanitizedValue === null) return;
    dispatch({
      type: APP_ACTIONS.UPDATE_CORE_SET_FIELD,
      payload: {
        planId, dayId, coreBlockId: coreId, coreExerciseId,
        ...getWorkoutAddress(currentCycle, workoutSession),
        setIndex: setNumber, field, value: sanitizedValue,
      },
    });
  }

  function handleCloseCoreBlock() {
    if (isReadOnly || !canCloseBlock) return;
    if (dayMode === "active" && !coreBlockLog.closedAt) {
      dispatch({
        type: APP_ACTIONS.MARK_CORE_BLOCK_CLOSED,
        payload: {
          planId, dayId, coreBlockId: coreId,
          ...getWorkoutAddress(currentCycle, workoutSession),
          closedAt: new Date().toISOString(),
        },
      });
    }
    navigate(`/plan/${planId}/day/${dayId}`);
  }

  if (!plan || !dayDetails || !coreBlock) {
    const fallbackTo = plan ? `/plan/${planId}/cycle` : "/";
    const fallbackLabel = plan ? "Return to cycle" : "Back to home";
    const context = plan
      ? `${plan.name}${dayDetails ? ` · ${dayDetails.label}` : ""}`
      : null;

    return (
      <GuardState
        eyebrow={t("Core unavailable")}
        context={context}
        title={t("This Core block could not be loaded.")}
        description={t("The support block does not belong to this training day, or its source data is unavailable. Return to a valid workout position.")}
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
        eyebrow={t("Core checkpoint")}
        context={`${plan.name} · ${dayDetails.label}`}
        title={t("Start a cycle first.")}
        description={t("Core logging becomes available after you explicitly start the plan cycle from Plan Overview.")}
        primaryTo={`/plan/${planId}`}
        primaryLabel={t("Go to plan overview")}
      />
    );
  }

  if (needsDayEntryFirst) {
    return (
      <GuardState
        eyebrow={t("Core checkpoint")}
        context={`${plan.name} · ${dayDetails.label}`}
        title={t("Open the day first.")}
        description={t("Enter the current day before opening its Core log. This keeps runtime creation inside the valid workout flow.")}
        backTo={`/plan/${planId}/cycle`}
        backLabel={t("Back to cycle")}
        primaryTo={`/plan/${planId}/day/${dayId}`}
        primaryLabel={t("Go to day")}
      />
    );
  }

  const corePageState = getCorePageState({ dayMode, isSaveUnconfirmed, core });

  return (
    <AppShell>
      <div className="space-y-5">
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <BackControl to={`/plan/${planId}/day/${dayId}`} className="shrink-0">{t("Back to day")}</BackControl>

            <p className="min-w-0 truncate text-right text-xs font-medium text-[#77818B]">{t("{plan} · Cycle {cycle} · {day}", { plan: plan.name, cycle: currentCycleNumber ?? 1, day: dayDetails.label })}</p>
          </div>

          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
            <span
              className="mt-1 h-10 w-1 rounded-full bg-[#A7A2D8]"
              aria-hidden="true"
            />

            <div className="min-w-0">
              <p
                className={`text-[0.68rem] font-semibold uppercase tracking-[0.14em] ${corePageState.className}`}
              >
                {t(corePageState.label)}
              </p>
              <h1 className="mt-2 text-[2rem] font-semibold leading-[1.02] tracking-[-0.045em] text-[#F3F5F1]">
                {t(coreBlock.name)}
              </h1>
              <p className="mt-2 text-sm leading-6 text-[#AAB2BA]">
                {t(coreBlock.focus)}
              </p>
            </div>
          </div>
        </header>

        {currentDayUnavailable || core.unavailable ? (
          <WorkoutRecordNotice currentDayUnavailable={currentDayUnavailable} />
        ) : null}

        {!canWork && !currentDayUnavailable && !core.unavailable ? (
          <section className="border-y border-[#2A3138] py-4">
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-[#A7A2D8]">{t("Read-only preview")}</p>
            {dayMode === "upcoming" ? (
              <p className="mt-2 text-sm leading-6 text-[#AAB2BA]">{t("Review the block structure now. Logging and Done controls unlock when this day becomes current.")}</p>
            ) : null}
          </section>
        ) : null}

        <CoreWorkflowCard
          coreBlock={coreBlock}
          core={core}
          dayMode={dayMode}
          isSaveUnconfirmed={isSaveUnconfirmed}
          isReadOnly={isReadOnly}
          canCloseBlock={canCloseBlock}
          key={JSON.stringify([workoutSession, planId, currentCycleNumber, dayId, coreId])}
          onToggleCoreSetDone={handleToggleCoreSetDone}
          onUpdateCoreSetField={handleUpdateCoreSetField}
          onCloseCoreBlock={handleCloseCoreBlock}
        />
      </div>
    </AppShell>
  );
}
