import { QuantityNormalizer } from './quantity-normalizer';

describe('QuantityNormalizer', () => {
  it('should normalize portion quantities with portionQuantityNormalized', () => {
    const qtyNormalized = QuantityNormalizer.computeQtyNormalized(
      {
        id: 7,
        quantityNormalized: 200,
        portionCount: 4,
        portionUnit: 'tranche',
        portionQuantityNormalized: 50,
      },
      3,
      'tranche',
    );

    expect(qtyNormalized).toBe(150);
  });

  it('should fall back to quantityNormalized / portionCount when needed', () => {
    const qtyNormalized = QuantityNormalizer.computeQtyNormalized(
      {
        id: 8,
        quantityNormalized: 300,
        portionCount: 6,
        portionUnit: 'tranche',
        portionQuantityNormalized: null,
      },
      2,
      'tranche',
    );

    expect(qtyNormalized).toBe(100);
  });

  it('should expose a default input unit from the product quantity unit', () => {
    expect(QuantityNormalizer.defaultInputUnit('kg')).toBe('g');
    expect(QuantityNormalizer.defaultInputUnit('l')).toBe('ml');
    expect(QuantityNormalizer.defaultInputUnit('unit')).toBe('unit');
  });
});
