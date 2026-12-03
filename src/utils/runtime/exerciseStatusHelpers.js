export function countPerformedSets(record) {
  return record?.rows.filter((row) => row.isDone).length ?? 0;
}

export function getExerciseStatus(record) {
  const performed = countPerformedSets(record);
  if (performed === 0) return "not-started";
  return record.ready && performed === record.rows.length ? "complete" : "partial";
}
