import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';

export type QuantityUnitDimension = 'mass' | 'volume' | 'count';

export interface QuantityUnitMeta {
  key: keyof typeof QuantityUnit;
  value: QuantityUnit;
  label: string;
  dimension: QuantityUnitDimension;
  factor?: number;
}

