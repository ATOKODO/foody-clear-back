import { Test, TestingModule } from '@nestjs/testing';
import { NutritionValueController } from './nutrition-value.controller';
import { NutritionValueService } from './nutrition-value.service';

describe('NutritionValueController', () => {
  let controller: NutritionValueController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NutritionValueController],
      providers: [NutritionValueService],
    }).compile();

    controller = module.get<NutritionValueController>(NutritionValueController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
