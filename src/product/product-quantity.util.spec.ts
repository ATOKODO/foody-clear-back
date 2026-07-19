import { BadRequestException } from '@nestjs/common';
import {
  clampNearZero,
  computeQtyNormalized,
  hasEnoughStock,
  isNearZero,
  toProductUnits,
} from './product-quantity.util';
import { ProductQuantityInputUnit } from './enums/product-quantity-input-unit.enum';

describe('product quantity utilities', () => {
  const product = {
    id: 1,
    quantityNormalized: 100,
    portionUnit: 'tranche',
    portionCount: 4,
    portionQuantityNormalized: 25,
  } as any;

  it('supports mass, volume, unit, and portion conversions', () => {
    expect(computeQtyNormalized(product, 2, ProductQuantityInputUnit.MG)).toBe(
      0.002,
    );
    expect(computeQtyNormalized(product, 2, ProductQuantityInputUnit.G)).toBe(
      2,
    );
    expect(computeQtyNormalized(product, 2, ProductQuantityInputUnit.KG)).toBe(
      2000,
    );
    expect(computeQtyNormalized(product, 2, ProductQuantityInputUnit.ML)).toBe(
      2,
    );
    expect(computeQtyNormalized(product, 2, ProductQuantityInputUnit.L)).toBe(
      2000,
    );
    expect(
      computeQtyNormalized(product, 2, ProductQuantityInputUnit.UNIT),
    ).toBe(200);
    expect(
      computeQtyNormalized(product, 2, ProductQuantityInputUnit.PACK),
    ).toBe(200);
    expect(
      computeQtyNormalized(product, 2, ProductQuantityInputUnit.SLICE),
    ).toBe(50);
    expect(toProductUnits(product, 50)).toBe(0.5);
    expect(toProductUnits(product, 0)).toBe(0);
  });

  it('rejects invalid conversions and handles stock epsilon helpers', () => {
    expect(() =>
      computeQtyNormalized(product, 0, ProductQuantityInputUnit.G),
    ).toThrow(BadRequestException);
    expect(() =>
      computeQtyNormalized(
        { ...product, quantityNormalized: null },
        1,
        ProductQuantityInputUnit.UNIT,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      computeQtyNormalized(
        { ...product, portionUnit: null },
        1,
        ProductQuantityInputUnit.SLICE,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      computeQtyNormalized(
        { ...product, portionQuantityNormalized: null, portionCount: null },
        1,
        ProductQuantityInputUnit.SLICE,
      ),
    ).toThrow(BadRequestException);
    expect(() => computeQtyNormalized(product, 1, 'unknown' as any)).toThrow(
      BadRequestException,
    );
    expect(() =>
      toProductUnits({ id: 1, quantityNormalized: null } as any, 1),
    ).toThrow(BadRequestException);
    expect(clampNearZero(0.0000001)).toBe(0);
    expect(clampNearZero(2)).toBe(2);
    expect(hasEnoughStock(10, 10)).toBe(true);
    expect(hasEnoughStock(9, 10)).toBe(false);
    expect(isNearZero(0.0000001)).toBe(true);
    expect(isNearZero(1)).toBe(false);
  });
});
