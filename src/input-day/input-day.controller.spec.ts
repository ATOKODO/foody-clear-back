import { Test, TestingModule } from '@nestjs/testing';
import { InputDayController } from './input-day.controller';
import {
  ConvertTemplateItemUseCase,
  CreateExternalMealEntryUseCase,
  CreateInputDayItemUseCase,
  CreateInputDayItemsUseCase,
  GetInputDayUseCase,
  GetInputMonthUseCase,
  GetInputWeekUseCase,
  RemoveExternalMealEntryUseCase,
  RemoveInputDayItemUseCase,
  SetManualTemplateUseCase,
  UpdateExternalMealEntryUseCase,
  UpdateInputDayItemUseCase,
} from 'src/contexts/planning/application/use-cases/input-day.use-cases';

describe('InputDayController', () => {
  let controller: InputDayController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [InputDayController],
      providers: [
        {
          provide: GetInputWeekUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: GetInputMonthUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: GetInputDayUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: CreateInputDayItemUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: CreateInputDayItemsUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: UpdateInputDayItemUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: RemoveInputDayItemUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: SetManualTemplateUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: ConvertTemplateItemUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: CreateExternalMealEntryUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: UpdateExternalMealEntryUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: RemoveExternalMealEntryUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<InputDayController>(InputDayController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should delegate month requests to the service', async () => {
    const useCase = (controller as any).getInputMonthUseCase as {
      execute: jest.Mock;
    };

    await controller.getInputMonth('2026-03-14', 'Europe/Paris');

    expect(useCase.execute).toHaveBeenCalledWith('2026-03-14', 'Europe/Paris');
  });
});
