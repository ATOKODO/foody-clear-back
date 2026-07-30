import { BadRequestException } from '@nestjs/common';
import { NutritionKey } from './enums/nutrition-key.enum';
import { NutritionUnit } from './enums/nutrition-unit.enum';

/** Defines the nutrition units accepted by each nutrition key. */
export const ALLOWED_NUTRITION_UNITS_BY_KEY: Record<
  NutritionKey,
  NutritionUnit[]
> = {
  [NutritionKey.ENERGY_KCAL]: [NutritionUnit.KCAL],
  [NutritionKey.ENERGY_KJ]: [NutritionUnit.KJ],
  [NutritionKey.FAT]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SATURATED_FAT]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.CARBOHYDRATE]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SUGARS]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.PROTEIN]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.FIBER]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SALT]: [NutritionUnit.G, NutritionUnit.MG],
};

/** Rejects a nutrition key/unit pair that cannot be stored consistently. */
export function assertNutritionUnitMatchesKey(
  key: NutritionKey | null | undefined,
  unit: NutritionUnit | null | undefined,
): void {
  if (key == null || unit == null) {
    return;
  }

  const allowedUnits = ALLOWED_NUTRITION_UNITS_BY_KEY[key] ?? [];
  if (!allowedUnits.includes(unit)) {
    throw new BadRequestException(
      `Invalid unit ${unit} for nutrition key ${key}. Allowed units: ${allowedUnits.join(', ')}`,
    );
  }
}
