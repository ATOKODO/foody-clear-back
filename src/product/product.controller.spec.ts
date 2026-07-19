import { Test, TestingModule } from '@nestjs/testing';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';

const mockService = {
  findAll: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
};

describe('ProductController', () => {
  let controller: ProductController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductController],
      providers: [{ provide: ProductService, useValue: mockService }],
    }).compile();

    controller = module.get<ProductController>(ProductController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Exemple de test de route POST /products
  describe('create', () => {
    it('should call service.create and return its result', async () => {
      const dto = {
        name: 'Pâtes',
        categoryId: 1,
        unitType: 'Paquet',
        quantityPerUnit: 500,
        quantityUnit: 'g',
      };
      const returned = { id: 1, ...dto };
      mockService.create.mockResolvedValue(returned);

      expect(await controller.create(dto as any)).toEqual(returned);
      expect(mockService.create).toHaveBeenCalledWith(dto);
    });
  });
});
