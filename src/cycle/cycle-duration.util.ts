import { DateTime } from 'luxon';
import { Cycle, CycleDurationType } from './entities/cycle.entity';

const DAYS_PER_MONTH_FALLBACK = 30;
const DAYS_PER_WEEK = 7;

export interface CycleDurationPresentation {
  durationDays: number;
  durationCount: number;
  durationType: CycleDurationType;
}

/** Resolves a cycle duration into its canonical number of days. */
export function resolveCycleDurationDays(
  cycle: Pick<Cycle, 'durationDays' | 'durationCount' | 'durationType'>,
): number {
  const directDuration = Number(cycle.durationDays);
  if (Number.isInteger(directDuration) && directDuration >= 1) {
    return directDuration;
  }

  const durationCount = Math.max(
    1,
    Math.trunc(Number(cycle.durationCount) || 0),
  );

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

/** Derives the most concise supported duration unit for a day count. */
export function deriveCycleDurationPresentation(
  durationDays: number,
): CycleDurationPresentation {
  const normalizedDurationDays = Math.max(
    1,
    Math.trunc(Number(durationDays) || 0),
  );

  if (normalizedDurationDays % DAYS_PER_MONTH_FALLBACK === 0) {
    return {
      durationDays: normalizedDurationDays,
      durationCount: normalizedDurationDays / DAYS_PER_MONTH_FALLBACK,
      durationType: CycleDurationType.MOIS,
    };
  }

  if (normalizedDurationDays % DAYS_PER_WEEK === 0) {
    return {
      durationDays: normalizedDurationDays,
      durationCount: normalizedDurationDays / DAYS_PER_WEEK,
      durationType: CycleDurationType.SEMAINE,
    };
  }

  return {
    durationDays: normalizedDurationDays,
    durationCount: normalizedDurationDays,
    durationType: CycleDurationType.JOUR,
  };
}

/** Normalizes all persisted cycle duration fields from their effective value. */
export function normalizeCycleDurationFields<
  T extends Pick<Cycle, 'durationDays' | 'durationCount' | 'durationType'>,
>(cycle: T): T & CycleDurationPresentation {
  const durationDays = resolveCycleDurationDays(cycle);
  return {
    ...cycle,
    ...deriveCycleDurationPresentation(durationDays),
  };
}

/** Computes the inclusive local end date for a cycle. */
export function computeCycleEndDateLocal(
  startDateLocal: string,
  durationDays: number,
): string {
  return (
    DateTime.fromISO(startDateLocal)
      .startOf('day')
      .plus({ days: durationDays - 1 })
      .toISODate() ?? startDateLocal
  );
}

/** Adds a number of calendar days to an ISO local date. */
export function addDaysToDateLocal(dateLocal: string, days: number): string {
  return (
    DateTime.fromISO(dateLocal).startOf('day').plus({ days }).toISODate() ??
    dateLocal
  );
}
