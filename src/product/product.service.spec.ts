import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { ObjectLiteral, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { ProductService } from './product.service';

type MockRepo<T extends ObjectLiteral = any> = Partial<
  Record<keyof Repository<T>, jest.Mock>
>;

const createMockRepo = <T extends ObjectLiteral = any>(): MockRepo<T> => ({
  findOne: jest.fn(),
  findBy: jest.fn(),
  findByIds: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
});

describe('ProductService', () => {
  let service: ProductService;
  let productRepo: MockRepo<Product>;
  let categoryRepo: MockRepo<Category>;
  let tagRepo: MockRepo<Tag>;
  let genericRepo: MockRepo<GenericProduct>;
  let nutritionRepo: MockRepo<NutritionValue>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductService,
        { provide: getRepositoryToken(Product), useValue: createMockRepo<Product>() },
        { provide: getRepositoryToken(Category), useValue: createMockRepo<Category>() },
        { provide: getRepositoryToken(Tag), useValue: createMockRepo<Tag>() },
        { provide: getRepositoryToken(GenericProduct), useValue: createMockRepo<GenericProduct>() },
        { provide: getRepositoryToken(NutritionValue), useValue: createMockRepo<NutritionValue>() },
      ],
    }).compile();

    service = module.get<ProductService>(ProductService);
    productRepo = module.get(getRepositoryToken(Product));
    categoryRepo = module.get(getRepositoryToken(Category));
    tagRepo = module.get(getRepositoryToken(Tag));
    genericRepo = module.get(getRepositoryToken(GenericProduct));
    nutritionRepo = module.get(getRepositoryToken(NutritionValue));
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
        quantityNormalized: 500,
        portionCount: null,
        portionUnit: null,
        portionQuantityNormalized: null,
        price: 3.99,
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
        category,
        tags,
        genericProduct: generic,
        nutritionValues: dto.nutritionValuesCreated as NutritionValue[],
      } as unknown as Product;

      (categoryRepo.findOne as jest.Mock).mockResolvedValue(category);
      (tagRepo.findBy as jest.Mock).mockResolvedValue(tags);
      (genericRepo.findOne as jest.Mock).mockResolvedValue(generic);
      (productRepo.create as jest.Mock).mockReturnValue({
        ...dto,
        category,
        tags,
        genericProduct: generic,
      });
      (productRepo.save as jest.Mock).mockResolvedValue(savedProd);
      (nutritionRepo.create as jest.Mock).mockImplementation((nv) => ({ ...nv, product: savedProd }));
      (nutritionRepo.save as jest.Mock).mockResolvedValue(dto.nutritionValuesCreated as any);

      const result = await service.create(dto as any);

      expect(categoryRepo.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(tagRepo.findBy).toHaveBeenCalledTimes(1);
      expect(productRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Test Product', genericProduct: generic }),
      );
      expect(result).toEqual(expect.objectContaining({ id: 99, name: 'Test Product' }));
    });

    it('should throw if category not found', async () => {
      (categoryRepo.findOne as jest.Mock).mockResolvedValue(null);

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
