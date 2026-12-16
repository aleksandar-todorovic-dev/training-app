import { resetScope, retainedRecords } from "../../data/publicInfo";
import { useTranslation } from "../../i18n/useTranslation";
import { useAppState } from "../../state/useAppState";
import SecondaryButton from "../common/SecondaryButton";
import LocalDataGuide from "./LocalDataGuide";
import WorkoutDataExports from "./WorkoutDataExports";

const reasons = {
  reset: "An older reset was interrupted. This version cannot finish it.",
  recovery: "Only recovery copies were found. They cannot be transferred as training history.",
  v1: "The V1 record cannot be transferred without risk of data loss.",
  v2: "The V2 record cannot be safely transferred. An older V1 record cannot replace it.",
};

export default function WorkoutReview({ heading }) {
  const { t } = useTranslation();
  const { persistence, confirmReview, cancelReview, retryPersistence } = useAppState();
  const { kind, source, reason, summary, resume } = persistence.review;
  const reset = kind === "reset";
  const adopt = kind === "adopt";
  const empty = source === "empty";
  const title = reset ? "Reset training progress" : adopt ? "The older records differ" :
    resume ? "Review the interrupted transfer" : "Review previous progress";
  const action = reset ? "Permanently reset both plans" : adopt ? "Use verified database progress" :
    empty ? "Start empty and keep originals" : "Transfer this history";

  return (
    <section className="mb-4 space-y-3 border-l-2 border-[#F1B864] p-3 text-sm leading-6 text-[#C1C7C2]">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold text-[#F4C87F]">{t(title)}</h2>
      {reset ? (
        <p>{t(resetScope)} {t(retainedRecords)}</p>
      ) : adopt ? (
        <p>{t("The verified database is the current history. Export both versions before continuing. They will stay separate.")}</p>
      ) : (
        <>
          {empty ? (
            <>
              <p>{t(reasons[reason])}</p>
              <p>{t("Starting empty creates a new history for both plans. The originals are kept for export only.")}</p>
            </>
          ) : (
            <p>{t("Transfer from {source} into this browser’s local database. Originals stay available for export.",
              { source: source.toUpperCase() })}</p>
          )}
          <p>{t("These records may predate later workouts or a reset. Check this site and browser profile, close older tabs and verify an external backup first.")}</p>
        </>
      )}
      {!empty && (
        <ul className="break-words font-semibold text-[#F1F4ED]">
          {summary.length ? summary.map(({ id, count, current }) => (
            <li key={id}>
              {id === "bulk-pro" ? "Bulk Pro" : id === "cut-pro" ? "Cut Pro" : id}
              {" · "}{t("Saved cycles {count} · Current cycle {current}", { count, current })}
            </li>
          )) : <li>{t("No saved cycles")}</li>}
        </ul>
      )}
      {persistence.dirty && <p>{t("Refreshing or closing this tab may lose your latest changes. Export a copy first.")}</p>}
      {reset && <p>{t("This cannot be undone. Export and check any copies you want to keep first.")}</p>}
      <WorkoutDataExports />
      <LocalDataGuide />
      <div className="flex flex-col gap-2">
        <SecondaryButton onClick={cancelReview}>{t("Cancel")}</SecondaryButton>
        {!reset && <SecondaryButton onClick={retryPersistence}>{t("Try again")}</SecondaryButton>}
        <SecondaryButton className="border-[#F1B864] py-2" disabled={persistence.recovery === "reading"}
          onClick={confirmReview}>{t(action)}</SecondaryButton>
      </div>
    </section>
  );
}
