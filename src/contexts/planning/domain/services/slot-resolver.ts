import { DateTime } from 'luxon';
import { TimeWindow } from '../value-objects/time-window';
import {
  NutritionAccumulator,
  NutritionTotals,
  NutritionValueLike,
} from './nutrition-accumulator';

export type SlotDescriptorLike = {
  slotKey: string;
  startTime: string | null;
  endTime: string | null;
};

export type NutritionSlotLike = {
  id: number;
  key: string;
  title: string;
  sortOrder: number;
  startTime?: string | null;
  endTime?: string | null;
  nutritionValues?: NutritionValueLike[] | null;
};

export type NutritionSlotDescriptor = {
  slotId: number | null;
  slotKey: string;
  title: string;
  sortOrder: number;
  startTime: string | null;
  endTime: string | null;
  nutritionValue: NutritionTotals | null;
};

export type StoredSlotKeyLike = {
  slot?: { key?: string | null } | null;
  slotKey?: string | null;
};

export type OccurrenceDateLike = {
  occurredAt?: Date | string | null;
  insertedAt: Date | string;
};

/** Resolves and trims a stored slot key from its relation or legacy field. */
export function resolveStoredSlotKey(value: StoredSlotKeyLike): string | null {
  const resolved = value.slot?.key ?? value.slotKey ?? null;
  return resolved?.trim().length ? resolved.trim() : null;
}

/** Resolves an occurrence date with insertion time as a legacy fallback. */
export function resolveOccurrenceDate(value: OccurrenceDateLike): Date {
  const resolved = value.occurredAt ?? value.insertedAt;
  return resolved instanceof Date ? resolved : new Date(String(resolved));
}

/** Converts a nutrition-aware slot to the shared API descriptor shape. */
export function buildSlotDescriptor(
  slot: NutritionSlotLike,
  nutritionAccumulator: NutritionAccumulator,
): NutritionSlotDescriptor {
  return {
    slotId: slot.id,
    slotKey: slot.key,
    title: slot.title,
    sortOrder: slot.sortOrder,
    startTime: slot.startTime ?? null,
    endTime: slot.endTime ?? null,
    nutritionValue: nutritionAccumulator.asNullableNutritionTotals(
      nutritionAccumulator.extractNutritionTotals(slot.nutritionValues),
    ),
  };
}

export class SlotResolver {
  /** Resolves the first configured slot containing a date-time in a timezone. */
  resolveForDateTime<T extends SlotDescriptorLike>(
    value: Date | string,
    slots: T[],
    timezone: string,
  ): T | null {
    if (slots.length === 0) {
      return null;
    }

    const parsedDate =
      value instanceof Date
        ? value
        : DateTime.fromISO(String(value)).toJSDate();
    let zonedDateTime = DateTime.fromJSDate(parsedDate, {
      zone: 'utc',
    }).setZone(timezone);
    if (!zonedDateTime.isValid) {
      zonedDateTime = DateTime.fromJSDate(parsedDate, { zone: 'utc' });
    }

    const secondsFromMidnight =
      zonedDateTime.hour * 3600 +
      zonedDateTime.minute * 60 +
      zonedDateTime.second;

    return (
      slots.find((slot) => {
        const window = TimeWindow.fromStrings(slot.startTime, slot.endTime);
        return window?.contains(secondsFromMidnight) ?? false;
      }) ?? null
    );
  }
}
