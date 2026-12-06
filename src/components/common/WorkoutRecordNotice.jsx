import { useTranslation } from "../../i18n/useTranslation";
import WorkoutDataExports from "../system/WorkoutDataExports";

export default function WorkoutRecordNotice({ currentDayUnavailable = false, finishBlock }) {
  const { t } = useTranslation();

  return (
    <div role="note" className="space-y-2 border-l-2 border-[#F1B864]/55 bg-[#F1B864]/[0.05] px-3 py-2 text-sm leading-5 text-[#E2D0AB]">
      <p className="font-semibold">
        {t(currentDayUnavailable ? "Current training day is unavailable" : "Workout record unavailable")}
      </p>
      <p>
        {t(currentDayUnavailable
          ? "This cycle has no usable current training position. Saved records are preserved."
          : finishBlock === "main"
            ? "All prescribed Main rows must be available to finish this day."
            : finishBlock === "position"
              ? "This day cannot be finished at the saved cycle position."
              : "Usable sets still count. Saved data is preserved.")}
      </p>
      <WorkoutDataExports onlyWhenSaved />
    </div>
  );
}
