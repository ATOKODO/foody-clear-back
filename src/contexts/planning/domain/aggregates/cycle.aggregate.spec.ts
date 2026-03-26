import { CycleAggregate } from './cycle.aggregate';

describe('CycleAggregate', () => {
  it('should normalize duration presentation and day-set timeline', () => {
    const normalized = CycleAggregate.normalize({
      durationDays: null,
      durationCount: 2,
      durationType: 'semaine',
      daySetOrder: [1, 0, 2],
      daySets: [{ id: 1 }, { id: 2 }],
    });

    expect(normalized.durationDays).toBe(14);
    expect(normalized.durationCount).toBe(2);
    expect(normalized.durationType).toBe('semaine');
    expect(normalized.daySetOrder).toHaveLength(14);
    expect(normalized.daySetOrder.slice(0, 3)).toEqual([1, 0, 2]);
  });

  it('should resolve the active day set from the normalized timeline', () => {
    const daySetId = CycleAggregate.resolveActiveDaySetId(
      {
        durationDays: 7,
        durationCount: 7,
        durationType: 'jour',
        daySetOrder: [0, 2, 0, 1, 0, 0, 0],
        daySets: [{ id: 1 }, { id: 2 }],
      },
      3,
    );

    expect(daySetId).toBe(1);
  });
});
