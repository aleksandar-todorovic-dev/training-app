import { useState } from "react";
import { useTranslation } from "../../i18n/useTranslation";
import { useAppState } from "../../state/useAppState";
import { WORKOUT_STORAGE_KEYS } from "../../storage/appStateStorage";
import { requestWorkoutDownload } from "../../storage/workoutExport";
import SecondaryButton from "../common/SecondaryButton";

const { v1, v2, reset } = WORKOUT_STORAGE_KEYS;
const exportLabels = {
  v2: "Export captured V2 record {value0}",
  v1: "Export captured V1 record {value0}",
  reset: "Export previous reset marker {value0}",
  recovery: "Export captured recovery copy {value0}",
};

export default function WorkoutDataExports({ onlyWhenSaved = false, showMemory = false }) {
  const { t } = useTranslation();
  const { isPersistenceAvailable, persistence, exportOriginal, exportMemory } = useAppState();
  const [message, setMessage] = useState("");
  if (onlyWhenSaved && !isPersistenceAvailable) return null;

  if (persistence?.backend === "indexed") return <WorkoutCopies />;

  const original = exportOriginal?.() ?? null;
  const captured = persistence?.resetRecords ?? [];
  const originalKey = persistence?.rawV2 != null ? v2 : v1;
  const showOriginal = original !== null && !captured.some(({ key, raw }) => key === originalKey && raw === original);
  if (!showOriginal && !captured.length && !showMemory) return null;

  function download(raw, filename) {
    setMessage(requestWorkoutDownload(raw, filename)
      ? "Download requested. Check your downloads to see whether the file was saved."
      : "The download could not be requested. Your progress has not been changed.");
  }

  const counts = { v1: 0, v2: 0, recovery: 0 };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {showOriginal ? (
        <>
          {persistence?.mode === "storage-conflict" ? (
            <p className="text-sm leading-5 text-[#C1C7C2]">{t("The original export contains the saved record this tab already holds.")}</p>
          ) : null}
          <SecondaryButton onClick={() => download(original, "cycle-coach-original.json")}>{t("Export original record")}</SecondaryButton>
        </>
      ) : null}
      {captured.length ? (
        <>
          <p className="text-sm leading-5 text-[#C1C7C2]">{t("This tab captured these records during the interrupted reset. They may have changed or been removed from storage since then.")}</p>
          {captured.map(({ key, raw }) => {
            const kind = key === v2 ? "v2" : key === v1 ? "v1" : "recovery";
            const number = ++counts[kind];
            return (
              <SecondaryButton key={`${kind}-${number}`} onClick={() => download(raw, `cycle-coach-captured-${kind}-${number}.json`)}>
                {t(exportLabels[kind], { value0: number })}
              </SecondaryButton>
            );
          })}
        </>
      ) : null}
      {showMemory ? (
        <SecondaryButton onClick={() => download(exportMemory(), "cycle-coach-unsaved.json")}>{t("Export this tab's in-memory progress")}</SecondaryButton>
      ) : null}
      {message ? <p className="text-sm leading-5 text-[#C1C7C2]" role="status">{t(message)}</p> : null}
    </div>
  );
}

function WorkoutCopies() {
  const { t } = useTranslation();
  const { persistence, exportMemory, exportCommitted, exportAdoption, recoverRecords } = useAppState();
  const { originals, captures, dirty, hasCommitted, recovery, partial, mode } = persistence;
  const [message, setMessage] = useState("");
  if (!dirty && !hasCommitted && !originals.length && !captures.length && !persistence.incomplete && !persistence.checkedCopies && mode === "ready") return null;

  function download(getRaw, label) {
    let requested = false;
    try { requested = requestWorkoutDownload(getRaw(), `cycle-coach-${label}.json`); }
    catch { /* The record may be too large to encode. */ }
    setMessage(requested
      ? "Download requested. Check your downloads to see whether the file was saved."
      : "The download could not be requested. Your progress has not been changed.");
  }

  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm leading-5 text-[#C1C7C2]">
      {dirty && (
        <SecondaryButton onClick={() => download(exportMemory, "unsaved")}>
          {t("Export this tab’s changes (save unconfirmed)")}
        </SecondaryButton>
      )}
      {hasCommitted && (
        <SecondaryButton onClick={() => download(exportCommitted, "confirmed-v2")}>
          {t("Export last verified save in this tab (V2)")}
        </SecondaryButton>
      )}
      {persistence.review?.kind === "adopt" && (
        <SecondaryButton onClick={() => download(exportAdoption, "verified-database")}>
          {t("Export verified database progress")}
        </SecondaryButton>
      )}
      {persistence.incomplete && <p role="status">{t("Some previous-version records could not be checked.")}</p>}
      {persistence.checkedCopies && !persistence.incomplete && !captures.length &&
        <p role="status">{t("No previous-version records found.")}</p>}
      {!!(originals.length || captures.length) && (
        <p>{t("These separate copies may be older. Copies held only in this tab can disappear when you close it.")}</p>
      )}
      {!!originals.length && <p>{t("Originals in this version’s database")}</p>}
      {originals.map(({ key, raw }, index) => (
        <div key={index} className="flex flex-col gap-1">
          {typeof key === "string" && <span className="break-all text-xs">{key}</span>}
          <SecondaryButton onClick={() => download(() => raw, `original-${index + 1}`)}>
            {t("Export original record {value0}", { value0: index + 1 })}
          </SecondaryButton>
        </div>
      ))}
      {!!captures.length && <p>{t("Previous-version records captured in this tab")}</p>}
      {captures.map(({ key, raw }, index) => {
        const kind = key === v2 ? "v2" : key === v1 ? "v1" : key === reset ? "reset" : "recovery";
        return (
          <SecondaryButton key={index} onClick={() => download(() => raw, `captured-${kind}-${index + 1}`)}>
            {t(exportLabels[kind], { value0: index + 1 })}
          </SecondaryButton>
        );
      })}
      {mode === "blocked" && (
        <>
          <SecondaryButton disabled={recovery === "reading"} onClick={recoverRecords}>
            {t("Look for readable records")}
          </SecondaryButton>
          {recovery === "empty" && <p role="status">{t("No training fragments could be read.")}</p>}
          {partial && (
            <>
              <p>{t("These fragments may be incomplete or come from different saves. They are not a full backup.")}</p>
              <SecondaryButton onClick={() => download(() => partial, "partial")}>
                {t("Export readable fragments")}
              </SecondaryButton>
            </>
          )}
        </>
      )}
      {message && <p role="status">{t(message)}</p>}
    </div>
  );
}
