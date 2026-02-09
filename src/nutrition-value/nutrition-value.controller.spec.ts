import { Test, TestingModule } from '@nestjs/testing';
import { NutritionValueController } from './nutrition-value.controller';
import { NutritionValueService } from './nutrition-value.service';

const mockService = {
  create: jest.fn(),
  findAll: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
};

describe('NutritionValueController', () => {
  let controller: NutritionValueController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NutritionValueController],
      providers: [{ provide: NutritionValueService, useValue: mockService }],
    }).compile();

    controller = module.get<NutritionValueController>(NutritionValueController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
