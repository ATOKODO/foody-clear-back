import { Test, TestingModule } from '@nestjs/testing';
import { GenericProductService } from './generic-product.service';

describe('GenericProductService', () => {
  let service: GenericProductService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [GenericProductService],
    }).compile();

    service = module.get<GenericProductService>(GenericProductService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
