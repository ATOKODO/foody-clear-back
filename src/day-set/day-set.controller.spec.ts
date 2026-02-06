import { Test, TestingModule } from '@nestjs/testing';
import { DaySetController } from './day-set.controller';
import { DaySetService } from './day-set.service';

describe('DaySetController', () => {
  let controller: DaySetController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DaySetController],
      providers: [
        {
          provide: DaySetService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<DaySetController>(DaySetController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
