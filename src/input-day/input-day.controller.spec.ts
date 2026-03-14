import { Test, TestingModule } from '@nestjs/testing';
import { InputDayController } from './input-day.controller';
import { InputDayService } from './input-day.service';

describe('InputDayController', () => {
  let controller: InputDayController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [InputDayController],
      providers: [
        {
          provide: InputDayService,
          useValue: {
            getInputWeek: jest.fn(),
            getInputMonth: jest.fn(),
            getInputDay: jest.fn(),
            createItem: jest.fn(),
            createItems: jest.fn(),
            updateItem: jest.fn(),
            removeItem: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<InputDayController>(InputDayController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should delegate month requests to the service', () => {
    const service = (controller as any).inputDayService as {
      getInputMonth: jest.Mock;
    };

    controller.getInputMonth('2026-03-14', 'Europe/Paris');

    expect(service.getInputMonth).toHaveBeenCalledWith('2026-03-14', 'Europe/Paris');
  });
});
