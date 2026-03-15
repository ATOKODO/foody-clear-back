import { NotFoundException } from '@nestjs/common';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { Product } from './entities/product.entity';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import { ProductPricingService } from './product-pricing.service';
import { ProductService } from './product.service';

describe('ProductService', () => {
  let service: ProductService;
  let productRepo: Record<string, jest.Mock>;
  let categoryRepo: Record<string, jest.Mock>;
  let tagRepo: Record<string, jest.Mock>;
  let genericRepo: Record<string, jest.Mock>;
  let nutritionRepo: Record<string, jest.Mock>;
  let priceVersionRepo: Record<string, jest.Mock>;
  let productPricingService: Record<keyof ProductPricingService, jest.Mock>;

  beforeEach(() => {
    productRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      remove: jest.fn(),
      create: jest.fn((value) => value),
      findBy: jest.fn(),
    };
    categoryRepo = {
      findOne: jest.fn(),
    };
    tagRepo = {
      findBy: jest.fn(),
    };
    genericRepo = {
      findOne: jest.fn(),
    };
    nutritionRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(),
    };
    priceVersionRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };
    productPricingService = {
      applyCurrentPrice: jest.fn(async (product) => product),
      applyCurrentPriceToMany: jest.fn(async (products) => products),
      resolvePriceAt: jest.fn(async () => ({
        price: 3.99,
        priceUnit: 'kg',
        activeVersion: null,
      })),
      ensureBaselineVersion: jest.fn(),
      createScheduledPriceVersion: jest.fn(),
      findPriceHistoryForProduct: jest.fn(),
      findProductOrFail: jest.fn(),
      assertPricePayload: jest.fn(),
      parseOptionalDateTime: jest.fn(() => null),
    } as unknown as Record<keyof ProductPricingService, jest.Mock>;

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Product) {
          return productRepo;
        }
        if (entity === Category) {
          return categoryRepo;
        }
        if (entity === Tag) {
          return tagRepo;
        }
        if (entity === GenericProduct) {
          return genericRepo;
        }
        if (entity === NutritionValue) {
          return nutritionRepo;
        }
        if (entity === ProductPriceVersion) {
          return priceVersionRepo;
        }
        throw new Error(`Unknown repository: ${String(entity)}`);
      }),
    };
    const dataSource = {
      transaction: jest.fn(async (callback: (value: typeof manager) => unknown) => callback(manager)),
    };

    service = new ProductService(
      dataSource as never,
      productRepo as never,
      categoryRepo as never,
      tagRepo as never,
      genericRepo as never,
      nutritionRepo as never,
      productPricingService as never,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create()', () => {
    it('should create a product with nutrition values and relations', async () => {
      const dto = {
        name: 'Test Product',
        barcode: '12345',
        categoryId: 1,
        tagIds: [1, 2],
        genericProductId: 5,
        unitType: 'Paquet',
        quantityPerUnit: 500,
        quantityUnit: 'g',
        portionCount: null,
        portionUnit: null,
        portionQuantityNormalized: null,
        price: 3.99,
        priceUnit: 'kg',
        url: 'http://example.com',
        memo: 'test',
        nutritionValuesCreated: [
          {
            nutritionKey: NutritionKey.PROTEIN,
            amount: 12,
            unit: NutritionUnit.G,
            reference: NutritionReference.PER_100G,
          },
        ],
      };

      const category = { id: 1, name: 'Fruits' } as Category;
      const tags = [{ id: 1 } as Tag, { id: 2 } as Tag];
      const generic = { id: 5 } as GenericProduct;
      const savedProd: Product = {
        id: 99,
        ...dto,
        quantityNormalized: 500,
        category,
        tags,
        genericProduct: generic,
        nutritionValues: dto.nutritionValuesCreated as NutritionValue[],
      } as unknown as Product;

      categoryRepo.findOne.mockResolvedValue(category);
      tagRepo.findBy.mockResolvedValue(tags);
      genericRepo.findOne.mockResolvedValue(generic);
      productRepo.save.mockResolvedValue(savedProd);
      nutritionRepo.save.mockResolvedValue(dto.nutritionValuesCreated as any);

      const result = await service.create(dto as any);

      expect(productPricingService.assertPricePayload).toHaveBeenCalledWith(3.99, 'kg');
      expect(productRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Test Product', genericProduct: generic }),
      );
      expect(priceVersionRepo.save).toHaveBeenCalledTimes(1);
      expect(result).toEqual(expect.objectContaining({ id: 99, name: 'Test Product' }));
    });

    it('should throw if category not found', async () => {
      categoryRepo.findOne.mockResolvedValue(null);

      await expect(
        service.create({
          name: 'X',
          categoryId: 999,
          unitType: 'Paquet',
          quantityPerUnit: 1,
          quantityUnit: 'g',
        } as any),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
