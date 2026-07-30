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
const NUTRITION_RESPONSE_KEY_INDEX = new Map(
  NUTRITION_RESPONSE_KEY_ORDER.map((key, index) => [key, index]),
);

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
  /** Computes normalized nutrition totals for one consumed product quantity. */
  computeItemNutritionValue(
    values: NutritionValueLike[] | null | undefined,
    qty: number,
  ): NutritionTotals {
    return this.accumulateNutritionValues(values, (value) =>
      this.computeScaledAmount(value, qty),
    );
  }

  /** Extracts normalized totals from nutrition values that are already scaled. */
  extractNutritionTotals(
    values: NutritionValueLike[] | null | undefined,
  ): NutritionTotals {
    return this.accumulateNutritionValues(values, (value) => value.amount);
  }

  /** Aggregates item totals and marks keys missing from any input as incomplete. */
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

  /** Computes actual-minus-target deltas while preserving incomplete markers. */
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

  /** Converts an empty totals object to the nullable response representation. */
  asNullableNutritionTotals(totals: NutritionTotals): NutritionTotals | null {
    return Object.keys(totals).length === 0 ? null : totals;
  }

  /** Maps a stored nutrition key to its stable API response key. */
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

  /** Converts a nutrition amount to the canonical unit for its nutrition key. */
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

  /** Scales a reference amount by the consumed normalized quantity. */
  private computeScaledAmount(value: NutritionValueLike, qty: number): number {
    return (value.amount * qty) / this.getReferenceDivisor(value.reference);
  }

  /** Returns the normalized-quantity divisor for a nutrition reference. */
  private getReferenceDivisor(reference: NutritionReference): number {
    return NUTRITION_REFERENCE_DIVISORS[reference];
  }

  /** Sorts response keys by the stable API order and then alphabetically. */
  private sortNutritionResponseKeys(keys: Iterable<string>): string[] {
    return Array.from(new Set(keys)).sort((left, right) => {
      const normalizedLeftIndex =
        NUTRITION_RESPONSE_KEY_INDEX.get(left) ?? Number.MAX_SAFE_INTEGER;
      const normalizedRightIndex =
        NUTRITION_RESPONSE_KEY_INDEX.get(right) ?? Number.MAX_SAFE_INTEGER;

      if (normalizedLeftIndex !== normalizedRightIndex) {
        return normalizedLeftIndex - normalizedRightIndex;
      }

      return left.localeCompare(right);
    });
  }

  /** Rounds every nutrition total to the API's two-decimal precision. */
  private roundNutritionTotals(totals: NutritionTotals): NutritionTotals {
    return Object.entries(totals).reduce<NutritionTotals>(
      (acc, [key, value]) => {
        acc[key] = this.roundNumber(value);
        return acc;
      },
      {},
    );
  }

  /** Rounds one numeric nutrition value to two decimal places. */
  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }

  /** Normalizes and accumulates nutrition values using the supplied amount resolver. */
  private accumulateNutritionValues(
    values: NutritionValueLike[] | null | undefined,
    resolveAmount: (value: NutritionValueLike) => number,
  ): NutritionTotals {
    const totals: NutritionTotals = {};

    (values ?? []).forEach((value) => {
      const key = this.toNutritionResponseKey(value.nutritionKey);
      if (!key) {
        return;
      }

      const normalized = this.normalizeNutritionAmount(
        resolveAmount(value),
        value.unit,
        value.nutritionKey,
      );
      if (normalized !== null) {
        totals[key] = (totals[key] ?? 0) + normalized;
      }
    });

    return this.roundNutritionTotals(totals);
  }
}
