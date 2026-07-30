export class TemplateCompatibilityPolicy {
  /** Returns unique template slot identifiers that are not allowed by a target. */
  static getInvalidSlotIds(
    templateSlotIds: Array<number | null | undefined>,
    allowedSlotIds: Array<number | null | undefined>,
  ): number[] {
    const allowed = new Set(
      allowedSlotIds.filter(
        (slotId): slotId is number => typeof slotId === 'number',
      ),
    );

    return Array.from(
      new Set(
        templateSlotIds.filter(
          (slotId): slotId is number =>
            typeof slotId === 'number' && !allowed.has(slotId),
        ),
      ),
    );
  }
}
