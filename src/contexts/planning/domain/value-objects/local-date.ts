import { DateTime } from 'luxon';

export class LocalDate {
  private constructor(private readonly isoDate: string) {}

  static parse(value: string): LocalDate {
    const parsed = DateTime.fromISO(value).startOf('day');
    if (!parsed.isValid || value.length !== 10) {
      throw new Error('LocalDate must be expressed as YYYY-MM-DD');
    }

    const isoDate = parsed.toISODate();
    if (!isoDate) {
      throw new Error('Unable to normalize LocalDate');
    }

    return new LocalDate(isoDate);
  }

  plusDays(days: number): LocalDate {
    const next = DateTime.fromISO(this.isoDate).plus({ days }).toISODate();
    if (!next) {
      throw new Error('Unable to add days to LocalDate');
    }

    return new LocalDate(next);
  }

  diffInDays(other: LocalDate): number {
    const currentDate = DateTime.fromISO(this.isoDate).startOf('day');
    const otherDate = DateTime.fromISO(other.isoDate).startOf('day');
    return Math.floor(currentDate.diff(otherDate, 'days').days);
  }

  toString(): string {
    return this.isoDate;
  }
}
