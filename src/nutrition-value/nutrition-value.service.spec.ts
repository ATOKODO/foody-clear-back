import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Product } from 'src/product/entities/product.entity';
import { NutritionValue } from './entities/nutrition-value.entity';
import { NutritionValueService } from './nutrition-value.service';

describe('NutritionValueService', () => {
  let service: NutritionValueService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NutritionValueService,
        {
          provide: getRepositoryToken(NutritionValue),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Product),
          useValue: {
            findOne: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<NutritionValueService>(NutritionValueService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

