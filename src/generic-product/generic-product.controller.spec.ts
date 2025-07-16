import { Test, TestingModule } from '@nestjs/testing';
import { GenericProductController } from './generic-product.controller';
import { GenericProductService } from './generic-product.service';

describe('GenericProductController', () => {
  let controller: GenericProductController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [GenericProductController],
      providers: [GenericProductService],
    }).compile();

    controller = module.get<GenericProductController>(GenericProductController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
