import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { Product } from './entities/product.entity';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import { PortionUnit } from './enums/portion-unit.enum';
import { QuantityUnit } from './enums/quantity-unit.enum';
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
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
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
      resolvePricesForProductsAt: jest.fn(),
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
      transaction: jest.fn(
        async (callback: (value: typeof manager) => unknown) =>
          callback(manager),
      ),
    };

    service = new ProductService(
      dataSource as never,
      productRepo as never,
      productPricingService as never,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('persists removal of all product nutrition values even with no updates', async () => {
    const existing = {
      id: 12,
      quantityPerUnit: 100,
      quantityUnit: QuantityUnit.G,
      quantityNormalized: 100,
      nutritionValues: [{ id: 5 }, { id: 6 }],
    } as Product;
    productRepo.findOne.mockResolvedValue(existing);
    await service.update(12, {
      nutritionValuesUpdated: [],
      nutritionValueIdsToRemove: [5, 6],
    });
    expect(nutritionRepo.delete).toHaveBeenCalledWith(
      expect.objectContaining({ product: { id: 12 } }),
    );
    expect(existing.nutritionValues).toEqual([]);
    expect(productRepo.save).toHaveBeenCalledWith(existing);
    expect(existing).not.toHaveProperty('nutritionValueIdsToRemove');
  });

  it('rejects unowned nutrition removals and contradictory commands before writing values', async () => {
    const existing = {
      id: 12,
      quantityNormalized: 100,
      nutritionValues: [
        {
          id: 5,
          nutritionKey: NutritionKey.PROTEIN,
          amount: 10,
          unit: NutritionUnit.G,
        },
      ],
    } as Product;
    productRepo.findOne.mockResolvedValue(existing);
    await expect(
      service.update(12, { nutritionValueIdsToRemove: [5, 999] }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update(12, {
        nutritionValueIdsToRemove: [5],
        nutritionValuesUpdated: [{ id: 5, amount: 12 }],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(nutritionRepo.delete).not.toHaveBeenCalled();
    expect(nutritionRepo.save).not.toHaveBeenCalled();
    expect(productRepo.save).not.toHaveBeenCalled();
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

      expect(productPricingService.assertPricePayload).toHaveBeenCalledWith(
        3.99,
        'kg',
      );
      expect(productRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Test Product',
          genericProduct: generic,
        }),
      );
      expect(priceVersionRepo.save).toHaveBeenCalledTimes(1);
      expect(result).toEqual(
        expect.objectContaining({ id: 99, name: 'Test Product' }),
      );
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

    it('should cover product reads, updates, removals, portions, nutrition, and price branches', async () => {
      const existing = {
        id: 12,
        name: 'Old product',
        barcode: 'old',
        quantityPerUnit: 100,
        quantityUnit: QuantityUnit.G,
        quantityNormalized: 100,
        portionCount: null,
        portionUnit: null,
        portionQuantityNormalized: null,
        price: 3,
        priceUnit: 'kg',
        tags: [{ id: 1 }],
        category: { id: 1 },
        nutritionValues: [
          {
            id: 5,
            nutritionKey: NutritionKey.PROTEIN,
            amount: 10,
            unit: NutritionUnit.G,
          },
        ],
      } as any;
      productRepo.find.mockResolvedValue([existing]);
      await expect(service.findAll()).resolves.toEqual([existing]);
      expect(
        productPricingService.applyCurrentPriceToMany,
      ).toHaveBeenCalledWith([existing]);
      productRepo.findOne.mockResolvedValue(existing);
      await expect(service.findOne(12)).resolves.toBe(existing);
      productRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(99)).rejects.toThrow(NotFoundException);

      productRepo.findOne.mockResolvedValue(existing);
      productRepo.save.mockResolvedValue(existing);
      categoryRepo.findOne.mockResolvedValue({ id: 2, name: 'New category' });
      tagRepo.findBy.mockResolvedValue([{ id: 2 }, { id: 3 }]);
      nutritionRepo.create.mockImplementation((value) => value);
      nutritionRepo.save.mockResolvedValue([]);
      productPricingService.resolvePriceAt.mockResolvedValue({
        price: 3,
        priceUnit: 'kg',
        activeVersion: null,
      });
      productPricingService.applyCurrentPrice.mockImplementation(
        async (value) => value,
      );
      await expect(
        service.update(12, {
          name: 'Updated',
          categoryId: 2,
          tagIdsToAdd: [2, 3],
          tagIdsToRemove: [1],
          quantityPerUnit: 200,
          quantityUnit: QuantityUnit.G,
          portionCount: 4,
          portionUnit: PortionUnit.SLICE,
          nutritionValuesUpdated: [
            { id: 5, amount: 12 },
            {
              nutritionKey: NutritionKey.PROTEIN,
              amount: 3,
              unit: NutritionUnit.G,
              reference: NutritionReference.PER_100G,
            },
          ],
          price: 4,
          priceUnit: 'kg',
        } as any),
      ).resolves.toBe(existing);
      expect(existing.name).toBe('Updated');
      expect(existing.category).toEqual({ id: 2, name: 'New category' });
      expect(existing.tags).toEqual([{ id: 2 }, { id: 3 }]);
      expect(existing.quantityNormalized).toBe(200);
      expect(existing.portionQuantityNormalized).toBe(50);
      expect(
        productPricingService.createScheduledPriceVersion,
      ).toHaveBeenCalled();

      await service.update(12, { clearCategory: true });
      expect(existing.category).toBeNull();
      await expect(
        service.update(12, {
          nutritionValuesUpdated: [{ id: 999, amount: 1 }],
        } as any),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(12, { price: null, priceUnit: null } as any),
      ).rejects.toThrow(BadRequestException);

      productRepo.findOne.mockResolvedValue(existing);
      productRepo.remove.mockResolvedValue(existing);
      await expect(service.remove(12)).resolves.toBe(existing);
      productRepo.findOne.mockResolvedValue(null);
      await expect(service.remove(12)).rejects.toThrow(NotFoundException);

      const helpers = service as any;
      expect(helpers.resolvePortionDefinition(100, null, null, null)).toEqual({
        portionCount: null,
        portionUnit: null,
        portionQuantityNormalized: null,
      });
      expect(
        helpers.resolvePortionDefinition(100, 2, PortionUnit.SLICE, null),
      ).toEqual(expect.objectContaining({ portionQuantityNormalized: 50 }));
      expect(
        helpers.resolvePortionDefinition(100, null, PortionUnit.SLICE, 25),
      ).toEqual(expect.objectContaining({ portionQuantityNormalized: 25 }));
      expect(
        helpers.resolvePortionDefinition(100, 2, PortionUnit.SLICE, 25, {
          bypassIfUntouched: true,
        }),
      ).toEqual(
        expect.objectContaining({
          portionCount: 2,
          portionQuantityNormalized: 25,
        }),
      );
      expect(() =>
        helpers.resolvePortionDefinition(100, 2, null, null),
      ).toThrow(BadRequestException);
      expect(() =>
        helpers.resolvePortionDefinition(100, null, PortionUnit.SLICE, null),
      ).toThrow(BadRequestException);
      expect(() =>
        helpers.resolvePortionDefinition(100, 0, PortionUnit.SLICE, null),
      ).toThrow(BadRequestException);
      expect(() =>
        helpers.resolvePortionDefinition(100, 2, PortionUnit.SLICE, 0),
      ).toThrow(BadRequestException);
      productRepo.findOne.mockResolvedValue(existing);
      await expect(
        service.update(12, {
          nutritionValuesUpdated: [
            {
              nutritionKey: NutritionKey.ENERGY_KCAL,
              amount: 1,
              unit: NutritionUnit.G,
              reference: NutritionReference.PER_100G,
            },
          ],
        } as any),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create({
          name: 'Unit product',
          quantityPerUnit: 1,
          quantityUnit: QuantityUnit.UNIT,
        } as any),
      ).resolves.toBeDefined();
      await expect(
        service.create({
          name: 'Pack product',
          quantityPerUnit: 1,
          quantityUnit: QuantityUnit.PACK,
        } as any),
      ).resolves.toBeDefined();
      expect(() =>
        helpers.resolvePortionDefinition(null, 2, PortionUnit.SLICE, null),
      ).toThrow(BadRequestException);

      await expect(
        helpers.updateProductPrice(
          {} as any,
          existing,
          { price: null, priceUnit: null },
          { price: null, priceUnit: null },
          new Date(),
        ),
      ).resolves.toBeUndefined();
      await expect(
        helpers.updateProductPrice(
          {} as any,
          existing,
          { price: 3, priceUnit: 'kg' },
          { price: 3, priceUnit: 'kg' },
          new Date(),
        ),
      ).resolves.toBeUndefined();
    });
  });
});
