import { DaySet } from 'src/day-set/entities/day-set.entity';
import {
  extractAssignedDaySetIds,
  normalizeDaySetTimeline,
} from 'src/shared/kernel/day-set-timeline';
import { resolveCycleDurationDays } from './cycle-duration.util';
import { Cycle } from './entities/cycle.entity';

export {
  CYCLE_DEFAULT_DAY_SET_ID,
  extractAssignedDaySetIds,
  hasAssignedDaySetsBeyondDuration,
  normalizeDaySetTimeline,
} from 'src/shared/kernel/day-set-timeline';

/** Resolves a cycle's persisted or relation-derived day-set timeline. */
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

/** Returns assigned day sets in timeline order, excluding unknown identifiers. */
export function getOrderedCycleDaySets(
  daySets: DaySet[],
  daySetOrder: number[] | null | undefined,
): DaySet[] {
  const daySetById = new Map(daySets.map((daySet) => [daySet.id, daySet]));

  return extractAssignedDaySetIds(daySetOrder)
    .map((id) => daySetById.get(id))
    .filter((daySet): daySet is DaySet => !!daySet);
}
