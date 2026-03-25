import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GenericProductService } from './generic-product.service';
import { GenericProduct } from './entities/generic-product.entity';

const mockGenericProductRepo = {
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  delete: jest.fn(),
};

describe('GenericProductService', () => {
  let service: GenericProductService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GenericProductService,
        {
          provide: getRepositoryToken(GenericProduct),
          useValue: mockGenericProductRepo,
        },
      ],
    }).compile();

    service = module.get<GenericProductService>(GenericProductService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
