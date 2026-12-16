import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslation } from "../../i18n/useTranslation";
import { useAppState } from "../../state/useAppState";
import SecondaryButton from "../common/SecondaryButton";
import WorkoutDataExports from "./WorkoutDataExports";
import WorkoutReview from "./WorkoutReview";
import LocalDataGuide from "./LocalDataGuide";
import WorkoutResetButton from "./WorkoutResetButton";

const recoveryCopy = {
  "migration-pending": ["Preparing saved progress", "Your saved progress is protected while we prepare it for this version. Training will be available after saving is verified."],
  "recovery-required": ["Saved progress needs your attention", "We could not safely load your saved progress. Training changes are paused and the original record has been kept."],
  "storage-unavailable": ["Saved progress is unavailable", "This browser could not read saved progress. Training is paused. Check your browser settings and try again."],
  "reset-incomplete": ["Progress reset is incomplete", "A reset was interrupted. Training is paused until it is completed. Some progress may already have been removed."],
  "storage-conflict": ["Progress changed in another tab", "Saving and training changes are paused. Another tab may have a newer saved record."],
};

/** Shared protection gate and non-blocking warning, using verified provider actions. */
export default function PersistenceNotice() {
  const { t } = useTranslation();
  const context = useAppState();
  const { persistence, isPersistenceAvailable, isWorkoutBlocked, retryPersistence,
    reloadProgress, restoreLegacyProgress, exportMemory } = context;
  const mode = persistence?.mode ?? "ready";
  const heading = useRef(null);

  useEffect(() => {
    if (isWorkoutBlocked) heading.current?.focus();
  }, [isWorkoutBlocked, mode]);

  if (persistence?.backend === "indexed") return <WorkoutStatus heading={heading} />;
  if (isPersistenceAvailable) return null;
  const failedReset = persistence?.operationError === "reset-failed" && mode === "storage-conflict";
  const [title, detail] = failedReset ? [
    "Saved progress needs your attention",
    "The operation could not be verified. No successful recovery or reset has been confirmed.",
  ] : recoveryCopy[mode] ?? [
    "Progress isn't being saved",
    "Avoid refreshing or closing this tab until saving succeeds again.",
  ];

  const showMemory = Boolean(exportMemory && persistence?.hasLoadedState &&
    (mode === "storage-conflict" || persistence.saveStatus === "failed" || mode === "reset-incomplete"));

  return (
    <section className="mb-5 border-l-2 border-[#F1B864] bg-[#F1B864]/[0.055] px-4 py-4"
      role={isWorkoutBlocked ? "alert" : "status"} aria-live="polite">
      <div className="flex gap-3">
        <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-[#F4C87F]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="text-base font-semibold text-[#F4C87F] focus-visible:outline focus-visible:outline-2">
            {t(title)}
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#C1C7C2]">{t(detail)}</p>
          {persistence?.operationError && mode !== "ready" && !failedReset ? (
            <p className="mt-2 text-sm leading-6 text-[#F4C87F]">{t("The operation could not be verified. No successful recovery or reset has been confirmed.")}</p>
          ) : null}
          <div className="mt-4 flex flex-col gap-2">
            {retryPersistence && !["storage-conflict", "reset-incomplete"].includes(mode) ? (
              <SecondaryButton onClick={retryPersistence}>{t("Try again")}</SecondaryButton>
            ) : null}
            <WorkoutDataExports showMemory={showMemory} />
            {mode === "storage-conflict" ? (
              <SecondaryButton onClick={() => {
                const message = t("Load the latest saved progress? Unsaved changes in this tab will be replaced. Export them first if you want to keep them.");
                const capturedWarning = t("Export any captured reset records you want to keep before loading the latest progress.");
                if (window.confirm(persistence?.resetRecords?.length ? `${message}\n\n${capturedWarning}` : message)) {
                  reloadProgress();
                }
              }}>{t("Load latest saved progress")}</SecondaryButton>
            ) : null}
            {mode === "recovery-required" && persistence?.canRestoreLegacy ? (
              <SecondaryButton onClick={() => {
                if (window.confirm(t("Restore the older V1 record? Newer workouts may be absent from your active progress. The current record must have a verified recovery copy before it can be replaced."))) restoreLegacyProgress();
              }}>{t("Restore older progress")}</SecondaryButton>
            ) : null}
            {["recovery-required", "reset-incomplete"].includes(mode) ||
              (mode === "migration-pending" && persistence?.operationError) ? (
              <WorkoutResetButton label={mode === "reset-incomplete" ? "Complete progress reset" : "Start with empty progress"} />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

const reviewProblems = {
  changed: "The records changed or could not be verified. Training is paused. Export available copies and check again.",
  incomplete: "Could not check all older records. Training is paused to protect your history.",
  reset: "Reset could not be verified. Check the latest saved progress before continuing.",
  cancelled: "Review cancelled. Training is paused until you choose how to continue.",
};

function WorkoutStatus({ heading }) {
  const { t } = useTranslation();
  const { persistence, retryPersistence } = useAppState();
  const { saveStatus, mode, hasCommitted, dirty } = persistence;
  const loading = mode === "loading";
  const blocked = mode === "blocked";
  const [expanded, setExpanded] = useState(false);
  const conflict = saveStatus === "conflict";
  if (persistence.review) return <WorkoutReview heading={heading} />;
  const status = loading ? "Checking local progress…" : reviewProblems[persistence.problem] ?? {
    confirmed: persistence.reset ? "Training progress reset for both plans. Older records may remain." :
      hasCommitted ? "Saved in this browser" : "Progress stays in this browser",
    pending: "Saving… Keep this tab open.",
    failed: "Not saved. You can keep logging in this tab.",
    uncertain: "We could not confirm the save. Training is paused.",
    conflict: "Saved progress may have changed. Training is paused.",
  }[saveStatus] ?? "Could not open progress. Close other training tabs and try again.";

  function retry() {
    if (conflict && !window.confirm(t("Load the latest saved progress? Unsaved changes in this tab will be replaced. Export them first if you want to keep them."))) return;
    retryPersistence();
  }

  return (
    <section className={blocked ? "mb-4 space-y-3 border-l-2 border-[#F1B864] p-3" :
      "sticky top-0 z-20 mb-2 max-h-[45dvh] overflow-auto bg-[#101419] py-2"}>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <p role="status" ref={blocked ? heading : null} tabIndex={blocked ? -1 : undefined}
          className={saveStatus === "confirmed" ? "text-xs text-[#AAB2BA]" : "text-sm font-semibold text-[#F4C87F]"}>
          {t(status)}
        </p>
        {!loading && saveStatus === "pending" && (
          <button type="button" className="min-h-11 shrink-0 text-sm underline"
            aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t("Export")}</button>
        )}
      </div>
      {!loading && (blocked || saveStatus === "failed") && (
        <>
          {dirty && <p className="my-2 text-sm text-[#E2D0AB]">{t("Refreshing or closing this tab may lose your latest changes. Export a copy first.")}</p>}
          <SecondaryButton className="my-2 w-full" onClick={retry}>
            {t(conflict ? "Load latest saved progress" : saveStatus === "uncertain" ? "Check save again" : "Try again")}
          </SecondaryButton>
          <WorkoutDataExports />
          {blocked && <LocalDataGuide />}
        </>
      )}
      {!loading && expanded && saveStatus === "pending" && <WorkoutDataExports />}
    </section>
  );
}
