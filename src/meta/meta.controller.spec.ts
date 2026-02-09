import { Test, TestingModule } from '@nestjs/testing';
import { MetaController } from './meta.controller';
import { MetaService } from './meta.service';

const mockMetaService = {
  getQuantityUnits: jest.fn(),
};

describe('MetaController', () => {
  let controller: MetaController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetaController],
      providers: [{ provide: MetaService, useValue: mockMetaService }],
    }).compile();

    controller = module.get<MetaController>(MetaController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return units metadata from service', () => {
    const payload = [{ key: 'G', value: 'g', label: 'Gramme (g)', dimension: 'mass', factor: 1 }];
    mockMetaService.getQuantityUnits.mockReturnValue(payload);

    expect(controller.getQuantityUnits()).toEqual(payload);
    expect(mockMetaService.getQuantityUnits).toHaveBeenCalled();
  });
});

