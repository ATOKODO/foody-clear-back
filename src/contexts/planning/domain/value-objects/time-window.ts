export class TimeWindow {
  private constructor(
    private readonly startSeconds: number,
    private readonly endSeconds: number,
  ) {}

  static fromStrings(
    startTime: string | null,
    endTime: string | null,
  ): TimeWindow | null {
    if (!startTime || !endTime) {
      return null;
    }

    const startSeconds = TimeWindow.parseTimeToSeconds(startTime);
    const endSeconds = TimeWindow.parseTimeToSeconds(endTime);
    if (startSeconds === null || endSeconds === null) {
      return null;
    }

    return new TimeWindow(startSeconds, endSeconds);
  }

  contains(secondsFromMidnight: number): boolean {
    if (this.startSeconds === this.endSeconds) {
      return true;
    }

    if (this.startSeconds < this.endSeconds) {
      return (
        secondsFromMidnight >= this.startSeconds &&
        secondsFromMidnight < this.endSeconds
      );
    }

    return (
      secondsFromMidnight >= this.startSeconds ||
      secondsFromMidnight < this.endSeconds
    );
  }

  static parseTimeToSeconds(value: string): number | null {
    const parts = value.split(':');
    if (parts.length < 2) {
      return null;
    }

    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = Number((parts[2] ?? '0').split('.')[0]);
    if (
      Number.isNaN(hours) ||
      Number.isNaN(minutes) ||
      Number.isNaN(seconds) ||
      hours < 0 ||
      hours > 23 ||
      minutes < 0 ||
      minutes > 59 ||
      seconds < 0 ||
      seconds > 59
    ) {
      return null;
    }

    return hours * 3600 + minutes * 60 + seconds;
  }
}
