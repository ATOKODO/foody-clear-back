export const CYCLE_DEFAULT_DAY_SET_ID = 0;

export class CycleTimelinePolicy {
  static extractAssignedDaySetIds(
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

  static hasAssignedDaySetsBeyondDuration(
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

  static normalizeDaySetTimeline(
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

  static resolveActiveDaySetId(
    daySetOrder: number[] | null | undefined,
    dayIndex: number,
  ): number {
    if (dayIndex < 0) {
      return CYCLE_DEFAULT_DAY_SET_ID;
    }

    return daySetOrder?.[dayIndex] ?? CYCLE_DEFAULT_DAY_SET_ID;
  }
}
