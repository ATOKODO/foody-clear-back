export const CYCLE_DEFAULT_DAY_SET_ID = 0;

/** Returns unique positive day-set identifiers in their configured order. */
export function extractAssignedDaySetIds(
  daySetOrder: number[] | null | undefined,
): number[] {
  const assignedIds: number[] = [];
  const seen = new Set<number>();

  (daySetOrder ?? []).forEach((value) => {
    if (
      !Number.isInteger(value) ||
      value <= CYCLE_DEFAULT_DAY_SET_ID ||
      seen.has(value)
    ) {
      return;
    }

    seen.add(value);
    assignedIds.push(value);
  });

  return assignedIds;
}

/** Checks whether configured day sets would be truncated by a duration. */
export function hasAssignedDaySetsBeyondDuration(
  daySetOrder: number[] | null | undefined,
  durationDays: number,
): boolean {
  if (!Array.isArray(daySetOrder) || durationDays < 0) {
    return false;
  }

  return daySetOrder
    .slice(durationDays)
    .some(
      (value) => Number.isInteger(value) && value > CYCLE_DEFAULT_DAY_SET_ID,
    );
}

/** Produces a fixed-length day-set timeline with default-day placeholders. */
export function normalizeDaySetTimeline(
  daySetOrder: number[] | null | undefined,
  durationDays: number,
): number[] {
  const normalizedDuration = Math.max(0, Math.trunc(durationDays));
  const timeline = Array.isArray(daySetOrder)
    ? daySetOrder
        .slice(0, normalizedDuration)
        .map((value) =>
          Number.isInteger(value) && value > 0
            ? value
            : CYCLE_DEFAULT_DAY_SET_ID,
        )
    : [];

  while (timeline.length < normalizedDuration) {
    timeline.push(CYCLE_DEFAULT_DAY_SET_ID);
  }

  return timeline;
}
