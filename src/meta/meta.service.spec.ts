import { Test, TestingModule } from '@nestjs/testing';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { MetaService } from './meta.service';

describe('MetaService', () => {
  let service: MetaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [MetaService],
    }).compile();

    service = module.get<MetaService>(MetaService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should expose all quantity units metadata', () => {
    const result = service.getQuantityUnits();

    expect(result).toHaveLength(Object.keys(QuantityUnit).length);
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'KG',
          value: QuantityUnit.KG,
          label: 'Kilogramme (kg)',
          dimension: 'mass',
          factor: 1000,
        }),
      ]),
    );
  });
});

