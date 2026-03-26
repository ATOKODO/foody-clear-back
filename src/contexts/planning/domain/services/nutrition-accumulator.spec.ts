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
});
