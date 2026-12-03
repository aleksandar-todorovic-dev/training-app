import { countPerformedSets, getExerciseStatus } from "./exerciseStatusHelpers.js";

export function getCoreBlockStatus({ exercises }) {
  if (exercises.every((record) => countPerformedSets(record) === 0)) return "not-started";
  return exercises.every((record) => getExerciseStatus(record) === "complete") ? "complete" : "partial";
}
