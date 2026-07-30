import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Product } from 'src/product/entities/product.entity';
import { NutritionKey } from './enums/nutrition-key.enum';
import { NutritionUnit } from './enums/nutrition-unit.enum';
import { NutritionValue } from './entities/nutrition-value.entity';
import { NutritionValueService } from './nutrition-value.service';
import { assertNutritionUnitMatchesKey } from './nutrition-unit.util';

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

  it('covers nutrition value CRUD and unit validation', async () => {
    const nutritionRepo = (service as any).nutritionRepo;
    const productRepo = (service as any).productRepo;
    const product = { id: 1, name: 'Rice' };
    const value = {
      id: 2,
      nutritionKey: NutritionKey.PROTEIN,
      amount: 8,
      unit: NutritionUnit.G,
      product,
    };
    productRepo.findOne.mockResolvedValue(product);
    nutritionRepo.create.mockReturnValue(value);
    nutritionRepo.save.mockResolvedValue(value);
    nutritionRepo.find.mockResolvedValue([value]);
    nutritionRepo.findOne.mockResolvedValue(value);
    nutritionRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(
      service.create({
        productId: 1,
        nutritionKey: NutritionKey.PROTEIN,
        amount: 8,
        unit: NutritionUnit.G,
        reference: 'PER_100G',
      } as any),
    ).resolves.toBe(value);
    await expect(service.findAll()).resolves.toEqual([value]);
    await expect(service.findOne(2)).resolves.toBe(value);
    await expect(
      service.update(2, { productId: 3, amount: 10 } as any),
    ).resolves.toBe(value);
    productRepo.findOne.mockResolvedValue(null);
    await expect(
      service.create({
        productId: 99,
        nutritionKey: NutritionKey.PROTEIN,
        amount: 1,
        unit: NutritionUnit.G,
      } as any),
    ).rejects.toThrow();
    productRepo.findOne.mockResolvedValue(product);
    await expect(
      service.create({
        productId: 1,
        nutritionKey: NutritionKey.ENERGY_KCAL,
        amount: 1,
        unit: NutritionUnit.G,
      } as any),
    ).rejects.toThrow();
    nutritionRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne(99)).rejects.toThrow();
    nutritionRepo.findOne.mockResolvedValue(value);
    productRepo.findOne.mockResolvedValue(null);
    await expect(service.update(2, { productId: 99 } as any)).rejects.toThrow();
    nutritionRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(99)).rejects.toThrow();
    expect(() =>
      assertNutritionUnitMatchesKey(NutritionKey.PROTEIN, NutritionUnit.KCAL),
    ).toThrow();
    expect(() => assertNutritionUnitMatchesKey(null, null)).not.toThrow();
  });
});
