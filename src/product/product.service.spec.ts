import { Test, TestingModule } from '@nestjs/testing';
import { ProductService } from './product.service';



describe('ProductService', () => {
  let service: ProductService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductService],
    }).compile();

    service = module.get<ProductService>(ProductService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

describe('create()', () => {
  it('should create a product with nutrition values and relations', async () => {
    // setup des mocks
  });

  it('should throw if category not found', async () => {
    // test d'erreur
  });
});
