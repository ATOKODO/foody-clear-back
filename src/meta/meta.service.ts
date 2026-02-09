import { Injectable } from '@nestjs/common';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { QuantityUnitMeta } from './meta.types';

type QuantityUnitInfo = Pick<QuantityUnitMeta, 'label' | 'dimension' | 'factor'>;

const QUANTITY_UNIT_INFO: Record<QuantityUnit, QuantityUnitInfo> = {
  [QuantityUnit.MG]: { label: 'Milligramme (mg)', dimension: 'mass', factor: 0.001 },
  [QuantityUnit.G]: { label: 'Gramme (g)', dimension: 'mass', factor: 1 },
  [QuantityUnit.KG]: { label: 'Kilogramme (kg)', dimension: 'mass', factor: 1000 },
  [QuantityUnit.ML]: { label: 'Millilitre (ml)', dimension: 'volume', factor: 1 },
  [QuantityUnit.L]: { label: 'Litre (l)', dimension: 'volume', factor: 1000 },
  [QuantityUnit.UNIT]: { label: 'Unite (unit)', dimension: 'count' },
  [QuantityUnit.PACK]: { label: 'Paquet (pack)', dimension: 'count' },
};

@Injectable()
export class MetaService {
  getQuantityUnits(): QuantityUnitMeta[] {
    return Object.entries(QuantityUnit).map(([key, value]) => {
      const info = QUANTITY_UNIT_INFO[value];
      return {
        key: key as keyof typeof QuantityUnit,
        value,
        label: info.label,
        dimension: info.dimension,
        ...(info.factor != null ? { factor: info.factor } : {}),
      };
    });
  }
}

