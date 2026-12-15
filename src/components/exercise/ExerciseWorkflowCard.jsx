import { useTranslation } from "../../i18n/useTranslation";
import { Fragment, useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ChevronDown,
  Crosshair,
  History,
  ListChecks,
  Zap,
} from "lucide-react";

import HelpSheet from "../common/HelpSheet";
import SetRow from "./SetRow";
import AdvancedMethodPanel from "./AdvancedMethodPanel";
import { RetainedPushUpValue } from "./MechanicalMethodPanel";
import { LEG_PRESS_LOAD_CONVENTION } from "../../data/advancedMethods/definitions.js";
import {
  exerciseHelp,
  advancedTechniqueHelpByType,
} from "../../data/contextualHelp";
import { revealPanelVariants } from "../../styles/motion";

const MotionDiv = motion.div;

const METHOD_SUMMARY_BY_TYPE = {
  "mechanical-dropset": "Mechanical dropset · exact sequence available",
  "mechanical-set": "Mechanical set · exact sequence available",
  "rest-pause": "Rest-pause · exact method available",
  dropset: "Dropset · exact method available",
  cluster: "Cluster set · exact structure available",
  "iso-stretch": "Iso stretch · exact timing available",
};

function cleanSummaryValue(value) {
  if (!value || typeof value !== "string") {
    return "—";
  }

  return value.replace(/^≈\s*/, "").trim();
}

// Normalizes compact target values for metric cells without changing source data.
function compactSummaryValue(value) {
  return cleanSummaryValue(value)
    .replace(/\s*x\s*/i, " x ")
    .replace(/\s*-\s*/g, "-")
    .replace(/(\d)\s*s\b/gi, "$1 s");
}

function getMethodSummary(advancedTechniqueType) {
  return Object.hasOwn(METHOD_SUMMARY_BY_TYPE, advancedTechniqueType)
    ? METHOD_SUMMARY_BY_TYPE[advancedTechniqueType]
    : "Advanced method · exact sequence available";
}

function TargetItem({ label, value }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0 px-1.5 text-center">
      <p className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-[#77818B]">
        {t(label)}
      </p>
      <p className="mt-1 whitespace-nowrap text-xs font-semibold tabular-nums text-[#F3F5F1] min-[360px]:text-sm">
        {t(value)}
      </p>
    </div>
  );
}

function DisclosureChevron({ isOpen, className = "text-[#AAB2BA]" }) {
  return (
    <ChevronDown
      className={`h-4 w-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${className} ${
        isOpen ? "rotate-180" : ""
      }`}
      aria-hidden="true"
    />
  );
}

/**
 * Displays one full exercise workflow.
 *
 * Runtime note:
 * The component receives runtime or preview set rows from the page layer and
 * delegates all row updates upward. It does not create or mutate runtime logs.
 */
export default function ExerciseWorkflowCard({
  exercise,
  sets = [],
  isReadOnly = false,
  recordUnavailable = false,
  prescribedSetCount,
  hasPreviousValues = false,
  dayMode = "inactive",
  isSaveUnconfirmed = false,
  isClosed = false,
  onToggleSetDone,
  onUpdateSetField,
  onCloseExercise,
  methodView,
  onMethodChange,
}) {
  const { t } = useTranslation();
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAdvancedHelpOpen, setIsAdvancedHelpOpen] = useState(false);
  const [isMethodOpen, setIsMethodOpen] = useState(false);
  const [isCoachNotesOpen, setIsCoachNotesOpen] = useState(false);
  const methodPanelId = useId();
  const legPressLoadGuidance = !isReadOnly && Object.values(methodView?.entries ?? {}).some(({ definition, editable }) =>
    editable && definition.revision === 1 && definition.base.loadConvention === LEG_PRESS_LOAD_CONVENTION)
    ? t("Record the total weight of added plates on both sides, excluding the sled, or the marked kg for the selected setting on a selectorized machine. Use the same convention for main sets and drops. Check carried-over values. Leave unknown kg blank.")
    : undefined;
  const coachNotesPanelId = useId();

  if (!exercise) {
    return null;
  }

  const prescriptionDisplay = exercise.prescription ?? "—";

  const {
    tempo = "—",
    targetRir = "—",
    rest = "—",
    progression,
    advancedTechnique,
    advancedTechniqueType,
    extraCues = [],
  } = exercise.details ?? {};

  const cleanedPrescriptionDisplay = compactSummaryValue(prescriptionDisplay);
  const cleanedTempo = compactSummaryValue(tempo);
  const cleanedTargetRir = compactSummaryValue(targetRir);
  const cleanedRest = compactSummaryValue(rest);

  const advancedTechniqueHelp = advancedTechniqueType
    ? advancedTechniqueHelpByType[advancedTechniqueType]
    : null;

  const methodSummary = getMethodSummary(advancedTechniqueType);
  const hasCoachNotes = Boolean(progression) || extraCues.length > 0;

  const isClosedLog = dayMode === "finished";
  const finishButtonLabel =
    isClosedLog || isClosed ? "Return to day" : "Finish exercise";
  const completedSetCount = sets.filter((set) => set.isDone).length;
  const setProgressLabel = t("{value0} of {value1} performed", { value0: completedSetCount, value1: sets.length });
  const previousValuesTitle = methodView?.pushUpBase
    ? hasPreviousValues ? "Previous compatible standard push-up values" : "No earlier compatible standard push-up values"
    : methodView?.preacherBase
    ? hasPreviousValues ? "Previous compatible wide-grip values" : "No earlier compatible wide-grip values"
    : hasPreviousValues ? "Previous main-set values" : "No earlier main-set values";

  return (
    <>
      <div className="space-y-5">
        {isReadOnly && !recordUnavailable ? (
          <section
            role="note"
            className="border-l-2 border-[#77818B] bg-[#13181D]/55 px-4 py-3"
          >
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#AAB2BA]">{t("Read-only preview")}</p>
            {dayMode === "upcoming" ? (
              <p className="mt-1 text-sm leading-6 text-[#AAB2BA]">{t("Review the prescription now. Logging opens when this day becomes current.")}</p>
            ) : null}
          </section>
        ) : null}

        {isClosedLog && !isReadOnly ? (
          <section
            role="note"
            className="border-l-2 border-[#79C89A] bg-[#79C89A]/[0.05] px-4 py-3"
          >
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#A7DDB9]">{t(isSaveUnconfirmed ? "Closed" : "Saved log")}</p>
            <p className="mt-1 text-sm leading-6 text-[#AAB2BA]">{t(isSaveUnconfirmed ? "You can still review and update the existing exercise and Core logs." : "Review or adjust the values already stored for this closed day.")}</p>
          </section>
        ) : null}

        <section className="border-b border-[#2A3138] pb-5">
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-[#B8F36B]" aria-hidden="true" />
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#77818B]">
              {t(isReadOnly ? "Exercise focus" : "Today's focus")}
            </p>
          </div>

          <p className="mt-2 text-base font-medium leading-6 text-[#E4E8E3]">
            {t(exercise.cue ??
              "Keep the movement controlled and log the work you actually perform.")}
          </p>
        </section>

        {advancedTechnique ? (
          <section className="border-y border-[#F1B864]/25 bg-[#F1B864]/[0.035] px-4 py-1">
            <button
              type="button"
              aria-expanded={isMethodOpen}
              aria-controls={methodPanelId}
              onClick={() => setIsMethodOpen((current) => !current)}
              className="flex min-h-14 w-full items-center justify-between gap-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F1B864]/70"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-[#F1B864]" aria-hidden="true" />
                  <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#F4C87F]">{t("Prescribed method")}</p>
                </div>
                <p className="mt-1 text-sm leading-5 text-[#AAB2BA]">
                  {t(isMethodOpen
                    ? "Use the sequence below before logging the working set."
                    : methodSummary)}
                </p>
              </div>

              <DisclosureChevron
                isOpen={isMethodOpen}
                className="text-[#F4C87F]"
              />
            </button>

            <AnimatePresence initial={false}>
              {isMethodOpen ? (
                <MotionDiv
                  id={methodPanelId}
                  className="border-t border-[#F1B864]/18 pb-4 pt-3"
                  variants={revealPanelVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <p className="text-sm leading-6 text-[#D8D0C1]">
                    {t(advancedTechnique)}
                  </p>

                  <p className="mt-3 border-l-2 border-[#F1B864]/45 pl-3 text-xs leading-5 text-[#AAB2BA]">{t("Advanced intensity methods are optional. Skip them when normal working sets are not controlled, form is breaking down, fatigue is too high, or pain or joint irritation is present.")}</p>

                  {advancedTechniqueHelp ? (
                    <button
                      type="button"
                      onClick={() => setIsAdvancedHelpOpen(true)}
                      className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-[#F1B864]/28 px-3 text-sm font-semibold text-[#F4C87F] transition-colors hover:bg-[#F1B864]/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F1B864]"
                    >{t("Open method help")}</button>
                  ) : null}
                </MotionDiv>
              ) : null}
            </AnimatePresence>
          </section>
        ) : null}

        <section className="overflow-hidden rounded-[1.25rem] border border-[#2A3138] bg-[#13181D] shadow-[0_18px_42px_rgba(0,0,0,0.22)]">
          <div className="px-3.5 pb-4 pt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-[#AAB2BA]" aria-hidden="true" />
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#77818B]">{t("Working targets")}</p>
              </div>

              <button
                type="button"
                onClick={() => setIsHelpOpen(true)}
                className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#AAB2BA] transition-colors hover:text-[#F3F5F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F36B]"
              >{t("Help")}</button>
            </div>

            <div className="mt-3 grid grid-cols-4 divide-x divide-[#2A3138] py-1">
              <TargetItem label="Sets" value={cleanedPrescriptionDisplay} />
              <TargetItem label="Tempo" value={cleanedTempo} />
              <TargetItem label="Rest" value={cleanedRest} />
              <TargetItem label="RIR" value={cleanedTargetRir} />
            </div>
          </div>

          <div className="border-t border-[#2A3138] bg-[#101419]/62">
            <div className="flex items-end justify-between gap-4 px-3.5 pb-3 pt-4">
              <div>
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[#77818B]">{t("Workbench")}</p>
                <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[#F3F5F1]">
                  {t(isReadOnly ? "Set preview" : "Today's work")}
                </h2>
              </div>

              <p className="shrink-0 text-xs font-semibold tabular-nums text-[#AAB2BA]">
                {recordUnavailable
                  ? t("{count} prescribed sets", { count: prescribedSetCount })
                  : isReadOnly ? t("{count} sets", { count: sets.length }) : setProgressLabel}
              </p>
            </div>

            {!isReadOnly ? (
              <div className="mx-3.5 mb-3 flex items-start gap-3 border-l-2 border-[#3A434C] px-3 py-1.5">
                <History className="mt-0.5 h-4 w-4 shrink-0 text-[#77818B]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#D7DDD7]">
                    {t(previousValuesTitle)}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-[#77818B]">
                    {t(hasPreviousValues
                      ? "Reference values may come from different earlier cycles. New sets start unchecked."
                      : "Today's performed work will become a next-cycle reference.")}
                  </p>
                </div>
              </div>
            ) : null}

            {methodView?.machineAssistance ? (
              <p id={`${methodPanelId}-assistance`} className="px-3 py-2 text-xs leading-5 text-[#AAB2BA]">
                {t("More assistance makes the pull-up easier on the same machine. Check today’s setting if kg carried over.")}
              </p>
            ) : null}
            {legPressLoadGuidance && (
              <p id={`${methodPanelId}-load`} className="px-3 py-2 text-xs leading-5 text-[#AAB2BA]">
                {legPressLoadGuidance}
              </p>
            )}
            {methodView?.preacherBase === true && (
              <p id={`${methodPanelId}-base`} className="px-3.5 pb-2 text-xs font-semibold text-[#D7DDD7]">
                {t("Wide-grip base")}
              </p>
            )}
            {methodView?.preacherBase === false && (
              <p className="px-3.5 pb-2 text-xs leading-5 text-[#AAB2BA]">
                {t("Saved reps may include both grips. Structured continuation logging is unavailable in this cycle.")}
              </p>
            )}
            {methodView?.pushUpBase === true && (
              <p id={`${methodPanelId}-base`} className="px-3.5 pb-2 text-xs font-semibold text-[#D7DDD7]">
                {t("Standard push-up base")}
              </p>
            )}
            {methodView?.pushUpBase === false && (
              <p className="px-3.5 pb-2 text-xs leading-5 text-[#AAB2BA]">
                {t("Saved reps may come from different or combined variations. Structured continuation logging is unavailable for this record.")}
              </p>
            )}
            <div
              className={`grid min-h-9 items-center gap-1 border-t border-[#2A3138] bg-[#171D22]/70 px-2 font-semibold uppercase text-[#77818B] ${
                methodView?.pushUpBase ? "text-[0.55rem] tracking-normal" : "text-[0.6rem] tracking-[0.08em]"
              } ${
                isReadOnly
                  ? "grid-cols-[1.9rem_minmax(0,1fr)]"
                  : methodView?.pushUpBase ? "grid-cols-[1.9rem_minmax(0,1fr)_3.25rem]" : "grid-cols-[1.9rem_minmax(0,1fr)_2.75rem]"
              }`}
              aria-hidden="true"
            >
              <span className="text-center">{t("Set")}</span>
              <span className={`grid text-center ${methodView?.pushUpBase
                ? "grid-cols-[minmax(4.75rem,1.15fr)_minmax(4rem,1fr)_minmax(0,0.8fr)]" : "grid-cols-3"}`}>
                <span>{t(methodView?.pushUpBase ? "Load" : methodView?.machineAssistance ? "Assistance (kg)" : "Kg")}</span>
                <span>{t("Reps")}</span>
                <span>{t("RIR")}</span>
              </span>
              {!isReadOnly ? <span className="text-center">{t("Done")}</span> : null}
            </div>

            <div>
              {methodView?.unavailable ? (
                <p role="note" className="border-t border-[#2A3138] px-3.5 py-3 text-sm text-[#AAB2BA]">{t("Method logging unavailable")}</p>
              ) : null}
              {sets.map((set) => (
                <Fragment key={`${exercise.id}-set-${set.setNumber}`}>
                  <SetRow
                    isReadOnly={isReadOnly}
                    showDoneControl={!isReadOnly}
                    setNumber={set.setNumber}
                    assistanceDescription={methodView?.machineAssistance ? `${methodPanelId}-assistance` : undefined}
                    weightDescription={legPressLoadGuidance ? `${methodPanelId}-load` : undefined}
                    setDescription={methodView?.preacherBase || methodView?.pushUpBase ? `${methodPanelId}-base` : undefined}
                    bodyweight={methodView?.pushUpBase}
                    weight={set.weight}
                    reps={set.reps}
                    rir={set.rir}
                    isDone={set.isDone}
                    onToggleDone={() => onToggleSetDone?.(set.setNumber, !set.isDone)}
                    onSetFieldChange={(field, value) =>
                      onUpdateSetField?.(set.setNumber, field, value)
                    }
                  />
                  {methodView?.pushUpBase && set.weight !== "" && (
                    <div className="px-3.5 py-2 text-xs leading-5 text-[#AAB2BA]">
                      <RetainedPushUpValue weight={set.weight} />
                    </div>
                  )}
                  {methodView?.entries[set.setNumber] ? (
                    <AdvancedMethodPanel
                      key={`${methodView.key}-${set.setNumber}`}
                      baseWeight={set.weight}
                      machineAssistance={methodView.machineAssistance}
                      setIndex={set.setNumber}
                      {...methodView.entries[set.setNumber]}
                      loadGuidance={legPressLoadGuidance}
                      onChange={(change) => onMethodChange?.(set.setNumber, change)}
                    />
                  ) : null}
                </Fragment>
              ))}
            </div>

            {!isReadOnly ? (
              <div className="border-t border-[#2A3138] px-3.5 pb-4 pt-3">
                <div className="mb-3 flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#77818B]">{t(methodView?.pushUpBase ? "Done marks the standard push-ups."
                    : methodView?.preacherBase ? "Done marks the wide-grip base." : "Done marks what was actually performed.")}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-[#AAB2BA]">
                    {t(setProgressLabel)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onCloseExercise}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B8F36B] px-5 text-sm font-semibold text-[#0B0E11] transition-colors hover:bg-[#C8F78F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8F78F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101419]"
                >
                  {t(finishButtonLabel)}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        </section>

        {hasCoachNotes ? (
          <section className="border-y border-[#2A3138]">
            <button
              type="button"
              aria-expanded={isCoachNotesOpen}
              aria-controls={coachNotesPanelId}
              onClick={() => setIsCoachNotesOpen((current) => !current)}
              className="flex min-h-16 w-full items-center justify-between gap-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B8F36B]/65"
            >
              <div>
                <h2 className="text-base font-semibold text-[#E4E8E3]">{t("Training notes")}</h2>
                <p className="mt-1 text-sm leading-5 text-[#77818B]">{t("Progression and extra execution cues.")}</p>
              </div>

              <DisclosureChevron isOpen={isCoachNotesOpen} />
            </button>

            <AnimatePresence initial={false}>
              {isCoachNotesOpen ? (
                <MotionDiv
                  id={coachNotesPanelId}
                  className="space-y-4 border-t border-[#2A3138] pb-5 pt-4"
                  variants={revealPanelVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  {progression ? (
                    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                      <span className="text-sm font-semibold tabular-nums text-[#77818B]">
                        01
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-[#E4E8E3]">{t("Progression")}</h3>
                        <p className="mt-1 text-sm leading-6 text-[#AAB2BA]">
                          {t(progression)}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {extraCues.length > 0 ? (
                    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 border-t border-[#2A3138] pt-4">
                      <span className="text-sm font-semibold tabular-nums text-[#77818B]">
                        {t(progression ? "02" : "01")}
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-[#E4E8E3]">{t("Extra cues")}</h3>
                        <ul className="mt-2 space-y-2">
                          {extraCues.map((cue) => (
                            <li
                              key={cue}
                              className="flex gap-2 text-sm leading-6 text-[#AAB2BA]"
                            >
                              <span className="mt-[0.65rem] h-1 w-1 shrink-0 rounded-full bg-[#77818B]" />
                              <span>{t(cue)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : null}
                </MotionDiv>
              ) : null}
            </AnimatePresence>
          </section>
        ) : null}
      </div>

      <HelpSheet
        isOpen={isHelpOpen}
        title={t(exerciseHelp.title)}
        intro={t(exerciseHelp.intro)}
        sections={exerciseHelp.sections}
        onClose={() => setIsHelpOpen(false)}
      />

      {advancedTechniqueHelp ? (
        <HelpSheet
          isOpen={isAdvancedHelpOpen}
          title={t(advancedTechniqueHelp.title)}
          intro={t(advancedTechniqueHelp.intro)}
          sections={advancedTechniqueHelp.sections}
          onClose={() => setIsAdvancedHelpOpen(false)}
        />
      ) : null}
    </>
  );
}
