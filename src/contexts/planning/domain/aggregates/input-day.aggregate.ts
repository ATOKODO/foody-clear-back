export class InputDayAggregate {
  static assignManualTemplate(templateId: number | null): {
    manualTemplateId: number | null;
  } {
    return {
      manualTemplateId: templateId,
    };
  }
}
