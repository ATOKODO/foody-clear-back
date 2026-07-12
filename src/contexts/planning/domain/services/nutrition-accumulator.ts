import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';

export type NutritionValueLike = {
  nutritionKey: NutritionKey | null | undefined;
  amount: number;
  unit: NutritionUnit | null | undefined;
  reference: NutritionReference;
};

export type NutritionTotals = Record<string, number>;
export type NutritionTotalsOrStatus = Record<string, number | string>;

export const INCOMPLETE_NUTRITION_VALUE = 'donnee incomplete';

const NUTRITION_KEY_TO_RESPONSE_KEY: Record<NutritionKey, string> = {
  [NutritionKey.ENERGY_KCAL]: 'energyKcal',
  [NutritionKey.ENERGY_KJ]: 'energyKj',
  [NutritionKey.FAT]: 'lipids',
  [NutritionKey.SATURATED_FAT]: 'saturatedFats',
  [NutritionKey.CARBOHYDRATE]: 'carbs',
  [NutritionKey.SUGARS]: 'sugars',
  [NutritionKey.PROTEIN]: 'proteins',
  [NutritionKey.FIBER]: 'fiber',
  [NutritionKey.SALT]: 'salt',
};

const NUTRITION_RESPONSE_KEY_ORDER = [
  'energyKcal',
  'energyKj',
  'proteins',
  'carbs',
  'lipids',
  'saturatedFats',
  'sugars',
  'fiber',
  'salt',
];

const MASS_NUTRITION_FACTORS: Partial<Record<NutritionUnit, number>> = {
  [NutritionUnit.G]: 1,
  [NutritionUnit.MG]: 1 / 1000,
};

const NUTRITION_CONVERSION_FACTORS: Partial<
  Record<NutritionKey, Partial<Record<NutritionUnit, number>>>
> = {
  [NutritionKey.ENERGY_KCAL]: {
    [NutritionUnit.KCAL]: 1,
    [NutritionUnit.KJ]: 1 / 4.184,
  },
  [NutritionKey.ENERGY_KJ]: {
    [NutritionUnit.KJ]: 1,
    [NutritionUnit.KCAL]: 4.184,
  },
  [NutritionKey.FAT]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SATURATED_FAT]: MASS_NUTRITION_FACTORS,
  [NutritionKey.CARBOHYDRATE]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SUGARS]: MASS_NUTRITION_FACTORS,
  [NutritionKey.PROTEIN]: MASS_NUTRITION_FACTORS,
  [NutritionKey.FIBER]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SALT]: MASS_NUTRITION_FACTORS,
};

const NUTRITION_REFERENCE_DIVISORS: Record<NutritionReference, number> = {
  [NutritionReference.PER_100G]: 100,
  [NutritionReference.PER_100ML]: 100,
};

export class NutritionAccumulator {
  computeItemNutritionValue(
    values: NutritionValueLike[] | null | undefined,
    qty: number,
  ): NutritionTotals {
    const totals: NutritionTotals = {};

    (values ?? []).forEach((value) => {
      const key = this.toNutritionResponseKey(value.nutritionKey);
      if (!key) {
        return;
      }

      const amount = this.computeScaledAmount(value, qty);
      const normalized = this.normalizeNutritionAmount(
        amount,
        value.unit,
        value.nutritionKey,
      );
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  extractNutritionTotals(
    values: NutritionValueLike[] | null | undefined,
  ): NutritionTotals {
    const totals: NutritionTotals = {};

    (values ?? []).forEach((value) => {
      const key = this.toNutritionResponseKey(value.nutritionKey);
      if (!key) {
        return;
      }

      const normalized = this.normalizeNutritionAmount(
        value.amount,
        value.unit,
        value.nutritionKey,
      );
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  aggregateNutrition(
    items: Array<{ nutritionValue: NutritionTotals }>,
    seedKeys: string[] = [],
  ): { totals: NutritionTotalsOrStatus; incompleteNutritionKeys: string[] } {
    const keySet = new Set<string>(seedKeys);
    items.forEach((item) => {
      Object.keys(item.nutritionValue).forEach((key) => keySet.add(key));
    });

    const orderedKeys = this.sortNutritionResponseKeys(keySet);
    const totals: NutritionTotalsOrStatus = {};
    const incompleteNutritionKeys: string[] = [];

    if (items.length === 0) {
      orderedKeys.forEach((key) => {
        totals[key] = 0;
      });
      return { totals, incompleteNutritionKeys };
    }

    orderedKeys.forEach((key) => {
      let presentCount = 0;
      let sum = 0;

      items.forEach((item) => {
        const value = item.nutritionValue[key];
        if (typeof value === 'number') {
          presentCount += 1;
          sum += value;
        }
      });

      if (presentCount === items.length) {
        totals[key] = this.roundNumber(sum);
        return;
      }

      totals[key] = INCOMPLETE_NUTRITION_VALUE;
      incompleteNutritionKeys.push(key);
    });

    return {
      totals,
      incompleteNutritionKeys,
    };
  }

  computeDeltaToTargets(
    totals: NutritionTotalsOrStatus,
    targets: NutritionTotals | null,
  ): NutritionTotalsOrStatus | null {
    if (!targets) {
      return null;
    }

    const deltas: NutritionTotalsOrStatus = {};
    const orderedTargetKeys = this.sortNutritionResponseKeys(
      Object.keys(targets),
    );

    orderedTargetKeys.forEach((key) => {
      const current = totals[key];
      if (typeof current !== 'number') {
        deltas[key] = INCOMPLETE_NUTRITION_VALUE;
        return;
      }

      deltas[key] = this.roundNumber(current - targets[key]);
    });

    return deltas;
  }

  asNullableNutritionTotals(totals: NutritionTotals): NutritionTotals | null {
    return Object.keys(totals).length === 0 ? null : totals;
  }

  private toNutritionResponseKey(
    nutritionKey: NutritionKey | null | undefined,
  ): string | null {
    if (!nutritionKey) {
      return null;
    }

    return (
      NUTRITION_KEY_TO_RESPONSE_KEY[nutritionKey] ??
      nutritionKey
        .toLowerCase()
        .replace(/_([a-z0-9])/g, (_, character: string) =>
          character.toUpperCase(),
        )
    );
  }

  private normalizeNutritionAmount(
    amount: number,
    unit: NutritionUnit | null | undefined,
    nutritionKey: NutritionKey | null | undefined,
  ): number | null {
    if (nutritionKey == null || unit == null) {
      return null;
    }

    const factor = NUTRITION_CONVERSION_FACTORS[nutritionKey]?.[unit];
    return factor == null ? null : amount * factor;
  }

  private computeScaledAmount(value: NutritionValueLike, qty: number): number {
    return (value.amount * qty) / this.getReferenceDivisor(value.reference);
  }

  private getReferenceDivisor(reference: NutritionReference): number {
    return NUTRITION_REFERENCE_DIVISORS[reference];
  }

  private sortNutritionResponseKeys(keys: Iterable<string>): string[] {
    return Array.from(new Set(keys)).sort((left, right) => {
      const leftIndex = NUTRITION_RESPONSE_KEY_ORDER.indexOf(left);
      const rightIndex = NUTRITION_RESPONSE_KEY_ORDER.indexOf(right);
      const normalizedLeftIndex =
        leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex;
      const normalizedRightIndex =
        rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex;

      if (normalizedLeftIndex !== normalizedRightIndex) {
        return normalizedLeftIndex - normalizedRightIndex;
      }

      return left.localeCompare(right);
    });
  }

  private roundNutritionTotals(totals: NutritionTotals): NutritionTotals {
    return Object.entries(totals).reduce<NutritionTotals>(
      (acc, [key, value]) => {
        acc[key] = this.roundNumber(value);
        return acc;
      },
      {},
    );
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
