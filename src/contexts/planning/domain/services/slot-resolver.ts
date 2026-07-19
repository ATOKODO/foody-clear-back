import { DateTime } from 'luxon';
import { TimeWindow } from '../value-objects/time-window';

export type SlotDescriptorLike = {
  slotKey: string;
  startTime: string | null;
  endTime: string | null;
};

export class SlotResolver {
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
