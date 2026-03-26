import { TemplateCompatibilityPolicy } from '../policies/template-compatibility.policy';

export class DaySetAggregate {
  static getInvalidTemplateSlotIds(
    templateSlotIds: Array<number | null | undefined>,
    allowedSlotIds: Array<number | null | undefined>,
  ): number[] {
    return TemplateCompatibilityPolicy.getInvalidSlotIds(
      templateSlotIds,
      allowedSlotIds,
    );
  }
}
