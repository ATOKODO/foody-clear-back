import { Injectable } from '@nestjs/common';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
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
    allowedUnits: [NutritionUnit.KCAL],
  },
  [NutritionKey.ENERGY_KJ]: {
    label: 'Energie (kJ)',
    allowedUnits: [NutritionUnit.KJ],
  },
  [NutritionKey.FAT]: {
    label: 'Lipides',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.SATURATED_FAT]: {
    label: 'Acides gras satures',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.CARBOHYDRATE]: {
    label: 'Glucides',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.SUGARS]: {
    label: 'Sucres',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.PROTEIN]: {
    label: 'Proteines',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.FIBER]: {
    label: 'Fibres',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
  [NutritionKey.SALT]: {
    label: 'Sel',
    allowedUnits: [NutritionUnit.G, NutritionUnit.MG],
  },
};

@Injectable()
export class MetaService {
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
