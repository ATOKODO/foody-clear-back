import { Test, TestingModule } from '@nestjs/testing';
import { NutritionValueService } from './nutrition-value.service';

describe('NutritionValueService', () => {
  let service: NutritionValueService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [NutritionValueService],
    }).compile();

    service = module.get<NutritionValueService>(NutritionValueService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
