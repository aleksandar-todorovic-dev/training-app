import { useState } from "react";
import { useTranslation } from "../../i18n/useTranslation";
import { useAppState } from "../../state/useAppState";
import { WORKOUT_STORAGE_KEYS } from "../../storage/appStateStorage";
import { requestWorkoutDownload } from "../../storage/workoutExport";
import SecondaryButton from "../common/SecondaryButton";

const { v1, v2 } = WORKOUT_STORAGE_KEYS;
const exportLabels = {
  v2: "Export captured V2 record {value0}",
  v1: "Export captured V1 record {value0}",
  recovery: "Export captured recovery copy {value0}",
};

export default function WorkoutDataExports({ onlyWhenSaved = false, showMemory = false }) {
  const { t } = useTranslation();
  const { isPersistenceAvailable, persistence, exportOriginal, exportMemory } = useAppState();
  const [message, setMessage] = useState("");
  if (onlyWhenSaved && !isPersistenceAvailable) return null;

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
