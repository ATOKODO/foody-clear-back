import { TimeWindow } from './time-window';

describe('TimeWindow', () => {
  it('parses valid windows and handles missing or invalid boundaries', () => {
    expect(TimeWindow.fromStrings(null, '10:00')).toBeNull();
    expect(TimeWindow.fromStrings('bad', '10:00')).toBeNull();
    expect(TimeWindow.parseTimeToSeconds('08:30:15')).toBe(30615);
    expect(TimeWindow.parseTimeToSeconds('08')).toBeNull();
    expect(TimeWindow.parseTimeToSeconds('25:00')).toBeNull();
  });

  it('supports equal, normal, and overnight windows', () => {
    expect(TimeWindow.fromStrings('08:00', '08:00')?.contains(1)).toBe(true);
    const normal = TimeWindow.fromStrings('08:00', '10:00')!;
    expect(normal.contains(8 * 3600)).toBe(true);
    expect(normal.contains(10 * 3600)).toBe(false);
    const overnight = TimeWindow.fromStrings('22:00', '02:00')!;
    expect(overnight.contains(23 * 3600)).toBe(true);
    expect(overnight.contains(1 * 3600)).toBe(true);
    expect(overnight.contains(12 * 3600)).toBe(false);
  });
});
