import { CycleTimelinePolicy } from './cycle-timeline.policy';

describe('CycleTimelinePolicy', () => {
  it('normalizes assigned ids and ignores invalid or duplicate values', () => {
    expect(
      CycleTimelinePolicy.extractAssignedDaySetIds([0, 2, 2, -1, 3, 1.5, 4]),
    ).toEqual([2, 3, 4]);
    expect(CycleTimelinePolicy.extractAssignedDaySetIds(null)).toEqual([]);
    expect(
      CycleTimelinePolicy.hasAssignedDaySetsBeyondDuration([0, 0, 3], 2),
    ).toBe(true);
    expect(
      CycleTimelinePolicy.hasAssignedDaySetsBeyondDuration([0, 0, 0], 2),
    ).toBe(false);
    expect(CycleTimelinePolicy.hasAssignedDaySetsBeyondDuration(null, 2)).toBe(
      false,
    );
    expect(CycleTimelinePolicy.hasAssignedDaySetsBeyondDuration([3], -1)).toBe(
      false,
    );
  });

  it('pads and sanitizes the timeline and resolves the active day set', () => {
    expect(
      CycleTimelinePolicy.normalizeDaySetTimeline([1, 0, -2, 3], 5),
    ).toEqual([1, 0, 0, 3, 0]);
    expect(CycleTimelinePolicy.normalizeDaySetTimeline(null, 2)).toEqual([
      0, 0,
    ]);
    expect(CycleTimelinePolicy.normalizeDaySetTimeline([1, 2], -1)).toEqual([]);
    expect(CycleTimelinePolicy.resolveActiveDaySetId([0, 4], -1)).toBe(0);
    expect(CycleTimelinePolicy.resolveActiveDaySetId([0, 4], 1)).toBe(4);
    expect(CycleTimelinePolicy.resolveActiveDaySetId(undefined, 5)).toBe(0);
  });
});
