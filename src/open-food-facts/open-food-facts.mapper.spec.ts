import { mapFoodFactsProduct } from './open-food-facts.mapper';

describe('Open Food Facts product mapping', () => {
  it('maps the name, package and normalized nutrition without using serving or contributor units', () => {
    const product = mapFoodFactsProduct('3017624010701', {
      product_name: 'Spread',
      product_name_fr: 'Pâte à tartiner',
      brands: 'Ferrero',
      quantity: '2 x 200 g',
      product_quantity: '400',
      product_quantity_unit: 'g',
      ingredients_text_fr: 'Sucre, noisettes',
      allergens_tags: ['en:milk', null],
      nutrition_grades: 'e',
      image_front_url:
        'https://images.openfoodfacts.org/images/products/301/762/401/0701/front_fr.400.jpg',
      nutriments: {
        'energy-kcal_100g': 539,
        energy_100g: 2255,
        proteins_100g: 6.3,
        proteins_unit: 'mg',
        proteins_serving: 0.9,
        salt_100g: 0,
        fat_100g: -1,
      },
    });
    expect(product).toMatchObject({
      name: 'Pâte à tartiner',
      quantityPerUnit: 400,
      quantityUnit: 'g',
      nutriScore: 'E',
      allergens: ['Lait'],
    });
    expect(product.nutritionValues).toEqual([
      {
        nutritionKey: 'ENERGY_KCAL',
        amount: 539,
        unit: 'KCAL',
        reference: 'PER_100G',
      },
      {
        nutritionKey: 'ENERGY_KJ',
        amount: 2255,
        unit: 'KJ',
        reference: 'PER_100G',
      },
      {
        nutritionKey: 'PROTEIN',
        amount: 6.3,
        unit: 'G',
        reference: 'PER_100G',
      },
      { nutritionKey: 'SALT', amount: 0, unit: 'G', reference: 'PER_100G' },
    ]);
  });

  it('uses per-100ml nutrition for liquids and keeps OFF package quantities in their normalized unit', () => {
    const product = mapFoodFactsProduct('00012345678905', {
      quantity: '1 l',
      product_quantity: 1000,
      product_quantity_unit: 'ml',
      nutriments: { sugars_100g: '12.5', sugars_value: 25 },
    });
    expect(product.quantityPerUnit).toBe(1000);
    expect(product.nutritionValues).toEqual([
      {
        nutritionKey: 'SUGARS',
        amount: 12.5,
        unit: 'G',
        reference: 'PER_100ML',
      },
    ]);
    expect(product.barcode).toBe('00012345678905');
  });

  it('does not invent missing values or expose untrusted image addresses', () => {
    const product = mapFoodFactsProduct('12345678', {
      product_name: '',
      product_quantity: 'six eggs',
      product_quantity_unit: 'unit',
      image_front_url: 'http://untrusted.test/image.jpg',
      nutrition_grades: 'unknown',
      nutriments: {
        sugars_100g: null,
        salt_100g: false,
        proteins_100g: 'unknown',
      },
    });
    expect(product).toMatchObject({
      name: null,
      quantityPerUnit: null,
      quantityUnit: null,
      nutriScore: null,
      imageUrl: null,
      nutritionValues: [],
    });
    expect(product.sourceUrl).toBe(
      'https://world.openfoodfacts.org/product/12345678',
    );
  });
});
