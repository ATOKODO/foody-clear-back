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

  it('should cover invalid units and stock helpers', () => {
    expect(
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        2,
        'kg',
      ),
    ).toBe(2000);
    expect(
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        2,
        'ml',
      ),
    ).toBe(2);
    expect(
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        2,
        'l',
      ),
    ).toBe(2000);
    expect(() =>
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: null,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        1,
        'unit',
      ),
    ).toThrow();
    expect(() =>
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        1,
        'tranche',
      ),
    ).toThrow();
    expect(() =>
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: 'tranche',
          portionQuantityNormalized: null,
        },
        1,
        'tranche',
      ),
    ).toThrow();
    expect(() =>
      QuantityNormalizer.computeQtyNormalized(
        {
          id: 1,
          quantityNormalized: 2,
          portionCount: null,
          portionUnit: null,
          portionQuantityNormalized: null,
        },
        1,
        'other',
      ),
    ).toThrow();
    expect(
      QuantityNormalizer.toProductUnits({ id: 1, quantityNormalized: 0 }, 0),
    ).toBe(0);
    expect(() =>
      QuantityNormalizer.toProductUnits({ id: 1, quantityNormalized: null }, 1),
    ).toThrow();
    expect(QuantityNormalizer.clampNearZero(2)).toBe(2);
    expect(QuantityNormalizer.hasEnoughStock(10, 10)).toBe(true);
    expect(QuantityNormalizer.isNearZero(1)).toBe(false);
  });
});
