import { RotateCcw } from "lucide-react";
import { useTranslation } from "../../i18n/useTranslation";
import { useAppState } from "../../state/useAppState";
import SecondaryButton from "../common/SecondaryButton";

export default function WorkoutResetButton({ label, utility = false }) {
  const { t } = useTranslation();
  const { persistence, exportOriginal, resetProgress } = useAppState();

  // No IndexedDB reset or legacy restore until the transition slice.
  if (persistence?.backend === "indexed") return null;

  function confirmReset() {
    const canExport = exportOriginal?.() != null ||
      (persistence?.hasLoadedState && persistence.saveStatus === "failed") ||
      persistence?.resetRecords?.length > 0;
    const message = [
      t("Permanently delete all local workout progress for Bulk Pro and Cut Pro, including saved records and recovery copies?"),
      canExport ? t("Export any records you want to keep before confirming.") : "",
      t("This cannot be undone. Your language and safety preferences will be kept."),
    ].filter(Boolean).join("\n\n");
    if (window.confirm(message)) resetProgress();
  }

  if (utility) {
    return (
      <button type="button" onClick={confirmReset}
        className="mx-auto flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-xs font-medium text-[#7E8994] transition-colors hover:text-[#98A2AC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F1F4ED]">
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        {t(label)}
      </button>
    );
  }
  return <SecondaryButton onClick={confirmReset}>{t(label)}</SecondaryButton>;
}
