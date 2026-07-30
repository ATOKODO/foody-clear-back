import { Injectable } from '@nestjs/common';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { ALLOWED_NUTRITION_UNITS_BY_KEY } from 'src/nutrition-value/nutrition-unit.util';
import { NutritionKeyMeta, QuantityUnitMeta } from './meta.types';

type QuantityUnitInfo = Pick<
  QuantityUnitMeta,
  'label' | 'dimension' | 'factor'
>;

const QUANTITY_UNIT_INFO: Record<QuantityUnit, QuantityUnitInfo> = {
  [QuantityUnit.MG]: {
    label: 'Milligramme (mg)',
    dimension: 'mass',
    factor: 0.001,
  },
  [QuantityUnit.G]: { label: 'Gramme (g)', dimension: 'mass', factor: 1 },
  [QuantityUnit.KG]: {
    label: 'Kilogramme (kg)',
    dimension: 'mass',
    factor: 1000,
  },
  [QuantityUnit.ML]: {
    label: 'Millilitre (ml)',
    dimension: 'volume',
    factor: 1,
  },
  [QuantityUnit.L]: { label: 'Litre (l)', dimension: 'volume', factor: 1000 },
  [QuantityUnit.UNIT]: { label: 'Unite (unit)', dimension: 'count' },
  [QuantityUnit.PACK]: { label: 'Paquet (pack)', dimension: 'count' },
};

type NutritionKeyInfo = Pick<NutritionKeyMeta, 'label' | 'allowedUnits'>;

const NUTRITION_KEY_INFO: Record<NutritionKey, NutritionKeyInfo> = {
  [NutritionKey.ENERGY_KCAL]: {
    label: 'Energie (kcal)',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.ENERGY_KCAL],
  },
  [NutritionKey.ENERGY_KJ]: {
    label: 'Energie (kJ)',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.ENERGY_KJ],
  },
  [NutritionKey.FAT]: {
    label: 'Lipides',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.FAT],
  },
  [NutritionKey.SATURATED_FAT]: {
    label: 'Acides gras satures',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.SATURATED_FAT],
  },
  [NutritionKey.CARBOHYDRATE]: {
    label: 'Glucides',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.CARBOHYDRATE],
  },
  [NutritionKey.SUGARS]: {
    label: 'Sucres',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.SUGARS],
  },
  [NutritionKey.PROTEIN]: {
    label: 'Proteines',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.PROTEIN],
  },
  [NutritionKey.FIBER]: {
    label: 'Fibres',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.FIBER],
  },
  [NutritionKey.SALT]: {
    label: 'Sel',
    allowedUnits: ALLOWED_NUTRITION_UNITS_BY_KEY[NutritionKey.SALT],
  },
};

@Injectable()
export class MetaService {
  /** Returns display metadata for every supported product quantity unit. */
  getQuantityUnits(): QuantityUnitMeta[] {
    return Object.entries(QuantityUnit).map(([key, value]) => {
      const info = QUANTITY_UNIT_INFO[value];
      const metadata = {
        key: key as keyof typeof QuantityUnit,
        value,
        label: info.label,
        dimension: info.dimension,
      };

      if (info.factor == null) {
        return metadata;
      }

      return { ...metadata, factor: info.factor };
    });
  }

  /** Returns display metadata and allowed units for every nutrition key. */
  getNutritionKeys(): NutritionKeyMeta[] {
    return Object.entries(NutritionKey).map(([key, value]) => {
      const info = NUTRITION_KEY_INFO[value];
      return {
        key: key as keyof typeof NutritionKey,
        value,
        label: info.label,
        allowedUnits: info.allowedUnits,
      };
    });
  }
}
