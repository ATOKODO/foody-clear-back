import {
  CYCLE_DEFAULT_DAY_SET_ID,
  extractAssignedDaySetIds,
  hasAssignedDaySetsBeyondDuration,
  normalizeDaySetTimeline,
} from 'src/shared/kernel/day-set-timeline';

export { CYCLE_DEFAULT_DAY_SET_ID } from 'src/shared/kernel/day-set-timeline';

export class CycleTimelinePolicy {
  /** Returns unique positive day-set identifiers in their configured order. */
  static extractAssignedDaySetIds(
    daySetOrder: number[] | null | undefined,
  ): number[] {
    return extractAssignedDaySetIds(daySetOrder);
  }

  /** Checks whether configured day sets would be truncated by a duration. */
  static hasAssignedDaySetsBeyondDuration(
    daySetOrder: number[] | null | undefined,
    durationDays: number,
  ): boolean {
    return hasAssignedDaySetsBeyondDuration(daySetOrder, durationDays);
  }

  /** Produces a fixed-length day-set timeline with default-day placeholders. */
  static normalizeDaySetTimeline(
    daySetOrder: number[] | null | undefined,
    durationDays: number,
  ): number[] {
    return normalizeDaySetTimeline(daySetOrder, durationDays);
  }

  /** Resolves the active day set for a zero-based cycle day index. */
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
