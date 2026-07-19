import { CycleAggregate } from './cycle.aggregate';

export class CycleAssignmentAggregate {
  static computeEndDateLocal(
    startDateLocal: string,
    durationDays: number,
  ): string {
    return CycleAggregate.computeEndDateLocal(startDateLocal, durationDays);
  }
}
