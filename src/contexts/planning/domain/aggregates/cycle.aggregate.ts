import { DateTime } from 'luxon';
import {
  CYCLE_DEFAULT_DAY_SET_ID,
  CycleTimelinePolicy,
} from '../policies/cycle-timeline.policy';

const DAYS_PER_MONTH_FALLBACK = 30;
const DAYS_PER_WEEK = 7;

type CycleSnapshot = {
  durationDays: number | null;
  durationCount: number;
  durationType: string;
  daySetOrder: number[] | null | undefined;
  daySets?: Array<{ id: number }>;
};

export class CycleAggregate {
  static resolveDurationDays(
    snapshot: Pick<
      CycleSnapshot,
      'durationDays' | 'durationCount' | 'durationType'
    >,
  ): number {
    const directDuration = Number(snapshot.durationDays);
    if (Number.isInteger(directDuration) && directDuration >= 1) {
      return directDuration;
    }

    const durationCount = Math.max(
      1,
      Math.trunc(Number(snapshot.durationCount) || 0),
    );

    switch (snapshot.durationType) {
      case 'semaine':
        return durationCount * DAYS_PER_WEEK;
      case 'mois':
        return durationCount * DAYS_PER_MONTH_FALLBACK;
      case 'jour':
      default:
        return durationCount;
    }
  }

  static deriveDurationPresentation(durationDays: number): {
    durationDays: number;
    durationCount: number;
    durationType: string;
  } {
    const normalizedDurationDays = Math.max(
      1,
      Math.trunc(Number(durationDays) || 0),
    );

    if (normalizedDurationDays % DAYS_PER_MONTH_FALLBACK === 0) {
      return {
        durationDays: normalizedDurationDays,
        durationCount: normalizedDurationDays / DAYS_PER_MONTH_FALLBACK,
        durationType: 'mois',
      };
    }

    if (normalizedDurationDays % DAYS_PER_WEEK === 0) {
      return {
        durationDays: normalizedDurationDays,
        durationCount: normalizedDurationDays / DAYS_PER_WEEK,
        durationType: 'semaine',
      };
    }

    return {
      durationDays: normalizedDurationDays,
      durationCount: normalizedDurationDays,
      durationType: 'jour',
    };
  }

  static normalize(snapshot: CycleSnapshot) {
    const durationDays = CycleAggregate.resolveDurationDays(snapshot);
    const timelineSource =
      Array.isArray(snapshot.daySetOrder) && snapshot.daySetOrder.length > 0
        ? snapshot.daySetOrder
        : (snapshot.daySets ?? []).map((daySet) => daySet.id);

    return {
      ...CycleAggregate.deriveDurationPresentation(durationDays),
      daySetOrder: CycleTimelinePolicy.normalizeDaySetTimeline(
        timelineSource,
        durationDays,
      ),
    };
  }

  static computeEndDateLocal(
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

  static addDays(dateLocal: string, days: number): string {
    return (
      DateTime.fromISO(dateLocal).startOf('day').plus({ days }).toISODate() ??
      dateLocal
    );
  }

  static resolveActiveDaySetId(
    snapshot: CycleSnapshot,
    dayIndex: number,
  ): number {
    const { daySetOrder } = CycleAggregate.normalize(snapshot);
    return CycleTimelinePolicy.resolveActiveDaySetId(daySetOrder, dayIndex);
  }

  static readonly defaultDaySetId = CYCLE_DEFAULT_DAY_SET_ID;
}
