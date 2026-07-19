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

  it('should support day, month, and calendar helpers', () => {
    expect(
      CycleAggregate.resolveDurationDays({
        durationDays: 5,
        durationCount: 1,
        durationType: 'jour',
      }),
    ).toBe(5);
    expect(
      CycleAggregate.resolveDurationDays({
        durationDays: null,
        durationCount: 2,
        durationType: 'mois',
      }),
    ).toBe(60);
    expect(CycleAggregate.deriveDurationPresentation(30)).toEqual({
      durationDays: 30,
      durationCount: 1,
      durationType: 'mois',
    });
    expect(CycleAggregate.deriveDurationPresentation(14)).toEqual({
      durationDays: 14,
      durationCount: 2,
      durationType: 'semaine',
    });
    expect(CycleAggregate.deriveDurationPresentation(0)).toEqual({
      durationDays: 1,
      durationCount: 1,
      durationType: 'jour',
    });
    expect(CycleAggregate.computeEndDateLocal('2026-01-01', 3)).toBe(
      '2026-01-03',
    );
    expect(CycleAggregate.addDays('2026-01-01', 3)).toBe('2026-01-04');
  });
});
