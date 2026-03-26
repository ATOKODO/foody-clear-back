import { TemplateCompatibilityPolicy } from '../policies/template-compatibility.policy';

export class TemplateAggregate {
  static getInvalidSlotIds(
    templateSlotIds: Array<number | null | undefined>,
    allowedSlotIds: Array<number | null | undefined>,
  ): number[] {
    return TemplateCompatibilityPolicy.getInvalidSlotIds(
      templateSlotIds,
      allowedSlotIds,
    );
  }
}
