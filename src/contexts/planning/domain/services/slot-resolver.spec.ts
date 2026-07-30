import { NutritionAccumulator } from './nutrition-accumulator';
import {
  buildSlotDescriptor,
  resolveOccurrenceDate,
  resolveStoredSlotKey,
} from './slot-resolver';

describe('resolveStoredSlotKey', () => {
  it('prefers the relation key and trims legacy values', () => {
    expect(
      resolveStoredSlotKey({
        slot: { key: 'breakfast' },
        slotKey: 'legacy-slot',
      }),
    ).toBe('breakfast');
    expect(resolveStoredSlotKey({ slot: null, slotKey: ' lunch ' })).toBe(
      'lunch',
    );
  });

  it('normalizes missing or blank keys to null', () => {
    expect(resolveStoredSlotKey({ slot: null, slotKey: ' ' })).toBeNull();
    expect(resolveStoredSlotKey({})).toBeNull();
  });
});

describe('resolveOccurrenceDate', () => {
  it('prefers occurrence time and falls back to insertion time', () => {
    const insertedAt = new Date('2026-01-01T08:00:00.000Z');
    const occurredAt = new Date('2026-01-01T09:00:00.000Z');

    expect(resolveOccurrenceDate({ occurredAt, insertedAt })).toBe(occurredAt);
    expect(resolveOccurrenceDate({ occurredAt: null, insertedAt })).toBe(
      insertedAt,
    );
    expect(
      resolveOccurrenceDate({
        occurredAt: '2026-01-01T10:00:00.000Z',
        insertedAt,
      }),
    ).toEqual(new Date('2026-01-01T10:00:00.000Z'));
  });
});

describe('buildSlotDescriptor', () => {
  it('maps slot fields and nullable nutrition totals', () => {
    expect(
      buildSlotDescriptor(
        {
          id: 1,
          key: 'breakfast',
          title: 'Breakfast',
          sortOrder: 1,
          startTime: '06:00:00',
          endTime: '09:00:00',
          nutritionValues: [],
        },
        new NutritionAccumulator(),
      ),
    ).toEqual(
      expect.objectContaining({
        slotId: 1,
        slotKey: 'breakfast',
        nutritionValue: null,
      }),
    );
  });
});
