import { ProductPriceUnit } from './enums/product-price-unit.enum';

const PRODUCT_UNIT_PRICE_UNITS = new Set<ProductPriceUnit>([
  ProductPriceUnit.UNIT,
  ProductPriceUnit.PACK,
  ProductPriceUnit.BOTTLE,
  ProductPriceUnit.BOX,
  ProductPriceUnit.BAG,
  ProductPriceUnit.CAN,
  ProductPriceUnit.JAR,
  ProductPriceUnit.OTHER,
]);

/** Checks whether a price unit represents a countable product container. */
export function isProductUnitPriceUnit(priceUnit: ProductPriceUnit): boolean {
  return PRODUCT_UNIT_PRICE_UNITS.has(priceUnit);
}

/** Converts a normalized consumed quantity into its monetary expense. */
export function resolveExpenseAmount(params: {
  price: number | null | undefined;
  priceUnit: ProductPriceUnit | null | undefined;
  qtyNormalized: number;
  qtyInProductUnits: number;
}): number | null {
  const { price, priceUnit, qtyNormalized, qtyInProductUnits } = params;
  if (price == null || !Number.isFinite(price) || priceUnit == null) {
    return null;
  }

  switch (priceUnit) {
    case ProductPriceUnit.KG:
      return roundCurrency((price * qtyNormalized) / 1000);
    case ProductPriceUnit.G:
      return roundCurrency(price * qtyNormalized);
    case ProductPriceUnit.L:
      return roundCurrency((price * qtyNormalized) / 1000);
    case ProductPriceUnit.ML:
      return roundCurrency(price * qtyNormalized);
    default:
      if (isProductUnitPriceUnit(priceUnit)) {
        return roundCurrency(price * qtyInProductUnits);
      }
      return null;
  }
}

/** Rounds a monetary value to two decimal places. */
export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}
