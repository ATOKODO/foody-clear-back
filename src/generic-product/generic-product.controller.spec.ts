import { Test, TestingModule } from '@nestjs/testing';
import { GenericProductController } from './generic-product.controller';
import { GenericProductService } from './generic-product.service';

const mockGenericProductService = {
  create: jest.fn(),
  findAll: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
};

describe('GenericProductController', () => {
  let controller: GenericProductController;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [GenericProductController],
      providers: [
        {
          provide: GenericProductService,
          useValue: mockGenericProductService,
        },
      ],
    }).compile();

    controller = module.get<GenericProductController>(GenericProductController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
