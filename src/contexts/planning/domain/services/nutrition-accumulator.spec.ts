import { NutritionAccumulator } from './nutrition-accumulator';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';

describe('NutritionAccumulator', () => {
  const accumulator = new NutritionAccumulator();

  it('should scale product nutrition values using the requested quantity', () => {
    const totals = accumulator.computeItemNutritionValue(
      [
        {
          nutritionKey: NutritionKey.PROTEIN,
          amount: 20,
          unit: NutritionUnit.G,
          reference: NutritionReference.PER_100G,
        },
        {
          nutritionKey: NutritionKey.CARBOHYDRATE,
          amount: 10,
          unit: NutritionUnit.G,
          reference: NutritionReference.PER_100G,
        },
      ],
      250,
    );

    expect(totals).toEqual({
      proteins: 50,
      carbs: 25,
    });
  });

  it('should flag incomplete nutrition totals when some items miss a key', () => {
    const aggregated = accumulator.aggregateNutrition([
      { nutritionValue: { proteins: 30, carbs: 20 } },
      { nutritionValue: { proteins: 10 } },
    ]);

    expect(aggregated.totals.proteins).toBe(40);
    expect(aggregated.totals.carbs).toBe('donnee incomplete');
    expect(aggregated.incompleteNutritionKeys).toEqual(['carbs']);
  });

  it('should handle empty, converted, unknown, and incomplete nutrition values', () => {
    expect(accumulator.computeItemNutritionValue(null, 100)).toEqual({});
    expect(
      accumulator.computeItemNutritionValue(
        [
          {
            nutritionKey: null,
            amount: 1,
            unit: NutritionUnit.G,
            reference: NutritionReference.PER_100G,
          },
          {
            nutritionKey: NutritionKey.PROTEIN,
            amount: 1000,
            unit: NutritionUnit.MG,
            reference: NutritionReference.PER_100G,
          },
          {
            nutritionKey: NutritionKey.ENERGY_KJ,
            amount: 418.4,
            unit: NutritionUnit.KJ,
            reference: NutritionReference.PER_100G,
          },
          {
            nutritionKey: NutritionKey.SALT,
            amount: 1,
            unit: null,
            reference: NutritionReference.PER_100G,
          },
        ],
        100,
      ),
    ).toEqual({ proteins: 1, energyKj: 418.4 });
    expect((accumulator as any).toNutritionResponseKey('CUSTOM_KEY')).toBe(
      'customKey',
    );
    expect(accumulator.extractNutritionTotals(undefined)).toEqual({});
    expect(accumulator.aggregateNutrition([], ['proteins', 'carbs'])).toEqual({
      totals: { proteins: 0, carbs: 0 },
      incompleteNutritionKeys: [],
    });
    expect(accumulator.computeDeltaToTargets(null as any, null)).toBeNull();
    expect(
      accumulator.computeDeltaToTargets(
        { proteins: 'donnee incomplete' },
        { proteins: 10 },
      ),
    ).toEqual({ proteins: 'donnee incomplete' });
    expect(accumulator.asNullableNutritionTotals({})).toBeNull();
    expect(accumulator.asNullableNutritionTotals({ proteins: 1 })).toEqual({
      proteins: 1,
    });
  });
});
