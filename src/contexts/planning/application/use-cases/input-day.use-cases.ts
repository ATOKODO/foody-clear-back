import {
  INPUT_DAY_COMMANDS_PORT,
  InputDayCommandsPort,
} from '../ports/input-day-commands.port';
import {
  PLANNING_READ_MODEL_PORT,
  PlanningReadModelPort,
} from '../ports/planning-read-model.port';

export class GetInputDayUseCase {
  /** Creates the query use case with its planning read model. */
  constructor(private readonly readModel: PlanningReadModelPort) {}

  /** Returns the composed planning view for one local date. */
  execute(dateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputDay(dateLocal, timezone);
  }
}

export class GetInputWeekUseCase {
  /** Creates the query use case with its planning read model. */
  constructor(private readonly readModel: PlanningReadModelPort) {}

  /** Returns the composed planning view for seven days from a local date. */
  execute(startDateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputWeek(startDateLocal, timezone);
  }
}

export class GetInputMonthUseCase {
  /** Creates the query use case with its planning read model. */
  constructor(private readonly readModel: PlanningReadModelPort) {}

  /** Returns the composed planning view for a local calendar month. */
  execute(dateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputMonth(dateLocal, timezone);
  }
}

export class SetManualTemplateUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Assigns or clears the manual template for one input day. */
  execute(
    dateLocal: string,
    dto: Parameters<InputDayCommandsPort['setTemplate']>[1],
  ) {
    return this.commands.setTemplate(dateLocal, dto);
  }
}

export class ConvertTemplateItemUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Converts one planned template item into a persisted input-day item. */
  execute(
    dateLocal: string,
    templateItemId: number,
    dto: Parameters<InputDayCommandsPort['convertTemplateItem']>[2],
  ) {
    return this.commands.convertTemplateItem(dateLocal, templateItemId, dto);
  }
}

export class CreateInputDayItemUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Adds one manually entered item to an input day. */
  execute(
    dateLocal: string,
    dto: Parameters<InputDayCommandsPort['createItem']>[1],
  ) {
    return this.commands.createItem(dateLocal, dto);
  }
}

export class CreateInputDayItemsUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Adds a batch of manually entered items to an input day. */
  execute(
    dateLocal: string,
    dto: Parameters<InputDayCommandsPort['createItems']>[1],
  ) {
    return this.commands.createItems(dateLocal, dto);
  }
}

export class UpdateInputDayItemUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Updates one persisted item on an input day. */
  execute(
    dateLocal: string,
    itemId: number,
    dto: Parameters<InputDayCommandsPort['updateItem']>[2],
  ) {
    return this.commands.updateItem(dateLocal, itemId, dto);
  }
}

export class RemoveInputDayItemUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Removes one persisted item from an input day. */
  execute(dateLocal: string, itemId: number): Promise<void> {
    return this.commands.removeItem(dateLocal, itemId);
  }
}

export class CreateExternalMealEntryUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Adds one external meal expense and macro entry to an input day. */
  execute(
    dateLocal: string,
    dto: Parameters<InputDayCommandsPort['createExternalEntry']>[1],
  ) {
    return this.commands.createExternalEntry(dateLocal, dto);
  }
}

export class UpdateExternalMealEntryUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Updates one external meal entry on an input day. */
  execute(
    dateLocal: string,
    entryId: number,
    dto: Parameters<InputDayCommandsPort['updateExternalEntry']>[2],
  ) {
    return this.commands.updateExternalEntry(dateLocal, entryId, dto);
  }
}

export class RemoveExternalMealEntryUseCase {
  /** Creates the command use case with the input-day command port. */
  constructor(private readonly commands: InputDayCommandsPort) {}

  /** Removes one external meal entry from an input day. */
  execute(dateLocal: string, entryId: number): Promise<void> {
    return this.commands.removeExternalEntry(dateLocal, entryId);
  }
}

export const inputDayUseCaseProviders = [
  {
    provide: GetInputDayUseCase,
    useFactory: (readModel: PlanningReadModelPort) =>
      new GetInputDayUseCase(readModel),
    inject: [PLANNING_READ_MODEL_PORT],
  },
  {
    provide: GetInputWeekUseCase,
    useFactory: (readModel: PlanningReadModelPort) =>
      new GetInputWeekUseCase(readModel),
    inject: [PLANNING_READ_MODEL_PORT],
  },
  {
    provide: GetInputMonthUseCase,
    useFactory: (readModel: PlanningReadModelPort) =>
      new GetInputMonthUseCase(readModel),
    inject: [PLANNING_READ_MODEL_PORT],
  },
  {
    provide: SetManualTemplateUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new SetManualTemplateUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: ConvertTemplateItemUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new ConvertTemplateItemUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: CreateInputDayItemUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new CreateInputDayItemUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: CreateInputDayItemsUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new CreateInputDayItemsUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: UpdateInputDayItemUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new UpdateInputDayItemUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: RemoveInputDayItemUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new RemoveInputDayItemUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: CreateExternalMealEntryUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new CreateExternalMealEntryUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: UpdateExternalMealEntryUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new UpdateExternalMealEntryUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
  {
    provide: RemoveExternalMealEntryUseCase,
    useFactory: (commands: InputDayCommandsPort) =>
      new RemoveExternalMealEntryUseCase(commands),
    inject: [INPUT_DAY_COMMANDS_PORT],
  },
];
