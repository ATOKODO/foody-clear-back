import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';

export type QuantityUnitDimension = 'mass' | 'volume' | 'count';

export interface QuantityUnitMeta {
  key: keyof typeof QuantityUnit;
  value: QuantityUnit;
  label: string;
  dimension: QuantityUnitDimension;
  factor?: number;
}

export interface NutritionKeyMeta {
  key: keyof typeof NutritionKey;
  value: NutritionKey;
  label: string;
  allowedUnits: NutritionUnit[];
}
