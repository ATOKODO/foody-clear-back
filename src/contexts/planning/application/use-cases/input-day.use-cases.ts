import {
  INPUT_DAY_COMMANDS_PORT,
  InputDayCommandsPort,
} from '../ports/input-day-commands.port';
import {
  PLANNING_READ_MODEL_PORT,
  PlanningReadModelPort,
} from '../ports/planning-read-model.port';

export class GetInputDayUseCase {
  constructor(private readonly readModel: PlanningReadModelPort) {}

  execute(dateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputDay(dateLocal, timezone);
  }
}

export class GetInputWeekUseCase {
  constructor(private readonly readModel: PlanningReadModelPort) {}

  execute(startDateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputWeek(startDateLocal, timezone);
  }
}

export class GetInputMonthUseCase {
  constructor(private readonly readModel: PlanningReadModelPort) {}

  execute(dateLocal: string, timezone?: string): Promise<unknown> {
    return this.readModel.getInputMonth(dateLocal, timezone);
  }
}

export class SetManualTemplateUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(dateLocal: string, dto: Parameters<InputDayCommandsPort['setTemplate']>[1]) {
    return this.commands.setTemplate(dateLocal, dto);
  }
}

export class ConvertTemplateItemUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(
    dateLocal: string,
    templateItemId: number,
    dto: Parameters<InputDayCommandsPort['convertTemplateItem']>[2],
  ) {
    return this.commands.convertTemplateItem(dateLocal, templateItemId, dto);
  }
}

export class CreateInputDayItemUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(dateLocal: string, dto: Parameters<InputDayCommandsPort['createItem']>[1]) {
    return this.commands.createItem(dateLocal, dto);
  }
}

export class CreateInputDayItemsUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(dateLocal: string, dto: Parameters<InputDayCommandsPort['createItems']>[1]) {
    return this.commands.createItems(dateLocal, dto);
  }
}

export class UpdateInputDayItemUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(
    dateLocal: string,
    itemId: number,
    dto: Parameters<InputDayCommandsPort['updateItem']>[2],
  ) {
    return this.commands.updateItem(dateLocal, itemId, dto);
  }
}

export class RemoveInputDayItemUseCase {
  constructor(private readonly commands: InputDayCommandsPort) {}

  execute(dateLocal: string, itemId: number): Promise<void> {
    return this.commands.removeItem(dateLocal, itemId);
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
];
