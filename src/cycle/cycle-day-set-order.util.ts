import { DaySet } from 'src/day-set/entities/day-set.entity';
import { resolveCycleDurationDays } from './cycle-duration.util';
import { Cycle } from './entities/cycle.entity';

export const CYCLE_DEFAULT_DAY_SET_ID = 0;

export function extractAssignedDaySetIds(
  daySetOrder: number[] | null | undefined,
): number[] {
  const assignedIds: number[] = [];
  const seen = new Set<number>();

  (daySetOrder ?? []).forEach((id) => {
    if (
      !Number.isInteger(id) ||
      id <= CYCLE_DEFAULT_DAY_SET_ID ||
      seen.has(id)
    ) {
      return;
    }

    seen.add(id);
    assignedIds.push(id);
  });

  return assignedIds;
}

export function hasAssignedDaySetsBeyondDuration(
  daySetOrder: number[] | null | undefined,
  durationDays: number,
): boolean {
  if (!Array.isArray(daySetOrder) || durationDays < 0) {
    return false;
  }

  return daySetOrder
    .slice(durationDays)
    .some((id) => Number.isInteger(id) && id > CYCLE_DEFAULT_DAY_SET_ID);
}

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

export function resolveCycleDaySetTimeline(
  cycle: Pick<
    Cycle,
    | 'daySetOrder'
    | 'daySets'
    | 'durationDays'
    | 'durationCount'
    | 'durationType'
  >,
): number[] {
  const rawTimeline =
    Array.isArray(cycle.daySetOrder) && cycle.daySetOrder.length > 0
      ? cycle.daySetOrder
      : (cycle.daySets ?? []).map((daySet) => daySet.id);

  return normalizeDaySetTimeline(rawTimeline, resolveCycleDurationDays(cycle));
}

export function getOrderedCycleDaySets(
  daySets: DaySet[],
  daySetOrder: number[] | null | undefined,
): DaySet[] {
  const daySetById = new Map(daySets.map((daySet) => [daySet.id, daySet]));

  return extractAssignedDaySetIds(daySetOrder)
    .map((id) => daySetById.get(id))
    .filter((daySet): daySet is DaySet => !!daySet);
}
