import {
  isProductUnitPriceUnit,
  resolveExpenseAmount,
  roundCurrency,
} from './product-price.util';
import { ProductPriceUnit } from './enums/product-price-unit.enum';

describe('product price utilities', () => {
  it('calculates mass, volume, and unit expenses and rejects incomplete prices', () => {
    expect(
      resolveExpenseAmount({
        price: 4,
        priceUnit: ProductPriceUnit.KG,
        qtyNormalized: 500,
        qtyInProductUnits: 2,
      }),
    ).toBe(2);
    expect(
      resolveExpenseAmount({
        price: 0.2,
        priceUnit: ProductPriceUnit.G,
        qtyNormalized: 5,
        qtyInProductUnits: 1,
      }),
    ).toBe(1);
    expect(
      resolveExpenseAmount({
        price: 3,
        priceUnit: ProductPriceUnit.L,
        qtyNormalized: 500,
        qtyInProductUnits: 1,
      }),
    ).toBe(1.5);
    expect(
      resolveExpenseAmount({
        price: 0.1,
        priceUnit: ProductPriceUnit.ML,
        qtyNormalized: 5,
        qtyInProductUnits: 1,
      }),
    ).toBe(0.5);
    expect(
      resolveExpenseAmount({
        price: 2,
        priceUnit: ProductPriceUnit.PACK,
        qtyNormalized: 1,
        qtyInProductUnits: 3,
      }),
    ).toBe(6);
    expect(
      resolveExpenseAmount({
        price: null,
        priceUnit: ProductPriceUnit.G,
        qtyNormalized: 1,
        qtyInProductUnits: 1,
      }),
    ).toBeNull();
    expect(
      resolveExpenseAmount({
        price: Number.NaN,
        priceUnit: ProductPriceUnit.G,
        qtyNormalized: 1,
        qtyInProductUnits: 1,
      }),
    ).toBeNull();
    expect(
      resolveExpenseAmount({
        price: 2,
        priceUnit: null,
        qtyNormalized: 1,
        qtyInProductUnits: 1,
      }),
    ).toBeNull();
    expect(
      resolveExpenseAmount({
        price: 2,
        priceUnit: ProductPriceUnit.OTHER,
        qtyNormalized: 1,
        qtyInProductUnits: 3,
      }),
    ).toBe(6);
    expect(isProductUnitPriceUnit(ProductPriceUnit.UNIT)).toBe(true);
    expect(isProductUnitPriceUnit(ProductPriceUnit.KG)).toBe(false);
    expect(roundCurrency(1.236)).toBe(1.24);
  });
});
