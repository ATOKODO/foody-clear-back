import { DateTime } from 'luxon';
import { Cycle, CycleDurationType } from './entities/cycle.entity';

const DAYS_PER_MONTH_FALLBACK = 30;
const DAYS_PER_WEEK = 7;

export function resolveCycleDurationDays(cycle: Pick<Cycle, 'durationDays' | 'durationCount' | 'durationType'>): number {
  const directDuration = Number(cycle.durationDays);
  if (Number.isInteger(directDuration) && directDuration >= 1) {
    return directDuration;
  }

  const durationCount = Math.max(1, Math.trunc(Number(cycle.durationCount) || 0));

  switch (cycle.durationType) {
    case CycleDurationType.SEMAINE:
      return durationCount * DAYS_PER_WEEK;
    case CycleDurationType.MOIS:
      return durationCount * DAYS_PER_MONTH_FALLBACK;
    case CycleDurationType.JOUR:
    default:
      return durationCount;
  }
}

export function computeCycleEndDateLocal(startDateLocal: string, durationDays: number): string {
  return (
    DateTime.fromISO(startDateLocal)
      .startOf('day')
      .plus({ days: durationDays - 1 })
      .toISODate() ?? startDateLocal
  );
}
