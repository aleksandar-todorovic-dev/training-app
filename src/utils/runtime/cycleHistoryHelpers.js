export function getEarlierCycleNumbers(cycles, currentCycleNumber) {
  if (!cycles || typeof cycles !== "object" || Array.isArray(cycles) ||
      !Number.isSafeInteger(currentCycleNumber) || currentCycleNumber <= 1) return [];
  return Object.keys(cycles).filter((key) => {
    const number = Number(key);
    return String(number) === key && Number.isSafeInteger(number) && number > 0 && number < currentCycleNumber;
  }).map(Number).sort((a, b) => b - a);
}
