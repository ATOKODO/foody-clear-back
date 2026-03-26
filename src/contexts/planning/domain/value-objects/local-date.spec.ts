import { LocalDate } from './local-date';

describe('LocalDate', () => {
  it('should normalize a valid ISO local date', () => {
    expect(LocalDate.parse('2026-03-26').toString()).toBe('2026-03-26');
  });

  it('should add days and compute day differences', () => {
    const start = LocalDate.parse('2026-03-26');
    const end = start.plusDays(5);

    expect(end.toString()).toBe('2026-03-31');
    expect(end.diffInDays(start)).toBe(5);
  });

  it('should reject invalid local date formats', () => {
    expect(() => LocalDate.parse('26/03/2026')).toThrow(
      'LocalDate must be expressed as YYYY-MM-DD',
    );
  });
});
