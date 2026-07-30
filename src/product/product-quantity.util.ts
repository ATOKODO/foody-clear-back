import { BadRequestException } from '@nestjs/common';
import { Product } from './entities/product.entity';
import { PortionUnit } from './enums/portion-unit.enum';
import { ProductQuantityInputUnit } from './enums/product-quantity-input-unit.enum';
import { convertToNormalizedQuantity } from 'src/shared/kernel/quantity-conversion';
export {
  clampNormalizedQuantity as clampNearZero,
  hasEnoughNormalizedQuantity as hasEnoughStock,
  isNormalizedQuantityNearZero as isNearZero,
  NORMALIZED_QUANTITY_EPSILON as STOCK_EPSILON,
} from 'src/shared/kernel/quantity-conversion';

type ProductQuantityContext = Pick<
  Product,
  | 'id'
  | 'quantityNormalized'
  | 'portionCount'
  | 'portionUnit'
  | 'portionQuantityNormalized'
>;

const PORTION_UNITS = new Set<ProductQuantityInputUnit>([
  ProductQuantityInputUnit.SLICE,
  ProductQuantityInputUnit.PIECE,
  ProductQuantityInputUnit.PART,
  ProductQuantityInputUnit.BOTTLE,
  ProductQuantityInputUnit.SERVING,
]);

/** Converts an input quantity to the product's normalized stock unit. */
export function computeQtyNormalized(
  product: ProductQuantityContext,
  qty: number,
  qtyUnit: ProductQuantityInputUnit,
): number {
  if (qty <= 0) {
    throw new BadRequestException('qty must be greater than 0');
  }

  const normalizedQuantity = convertToNormalizedQuantity(qty, qtyUnit);
  if (normalizedQuantity != null) {
    return normalizedQuantity;
  }

  if (
    qtyUnit === ProductQuantityInputUnit.UNIT ||
    qtyUnit === ProductQuantityInputUnit.PACK
  ) {
    if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
      throw new BadRequestException(
        `Product #${product.id} has no valid quantityNormalized for unit conversion`,
      );
    }
    return qty * product.quantityNormalized;
  }

  if (PORTION_UNITS.has(qtyUnit)) {
    const productPortionUnit = product.portionUnit as
      PortionUnit | null | undefined;
    if (
      !productPortionUnit ||
      productPortionUnit !== (qtyUnit as unknown as PortionUnit)
    ) {
      throw new BadRequestException(
        `Product #${product.id} does not support portion unit ${qtyUnit}`,
      );
    }

    const normalizedPerPortion =
      product.portionQuantityNormalized ??
      (product.portionCount && product.quantityNormalized
        ? product.quantityNormalized / product.portionCount
        : null);

    if (!normalizedPerPortion || normalizedPerPortion <= 0) {
      throw new BadRequestException(
        `Product #${product.id} has no valid portionQuantityNormalized`,
      );
    }

    return qty * normalizedPerPortion;
  }

  throw new BadRequestException(`Unsupported qtyUnit: ${qtyUnit}`);
}

/** Converts a normalized stock quantity to the product's package count. */
export function toProductUnits(
  product: Pick<Product, 'id' | 'quantityNormalized'>,
  qtyNormalized: number,
): number {
  if (!qtyNormalized) {
    return 0;
  }

  if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
    throw new BadRequestException(
      `Product #${product.id} has no valid quantityNormalized for stock conversion`,
    );
  }

  return qtyNormalized / product.quantityNormalized;
}
