import { BadRequestException } from '@nestjs/common';
import { Product } from './entities/product.entity';
import { PortionUnit } from './enums/portion-unit.enum';
import { ProductQuantityInputUnit } from './enums/product-quantity-input-unit.enum';

type ProductQuantityContext = Pick<
  Product,
  | 'id'
  | 'quantityNormalized'
  | 'portionCount'
  | 'portionUnit'
  | 'portionQuantityNormalized'
>;

const MASS_TO_G_FACTOR: Partial<Record<ProductQuantityInputUnit, number>> = {
  [ProductQuantityInputUnit.MG]: 0.001,
  [ProductQuantityInputUnit.G]: 1,
  [ProductQuantityInputUnit.KG]: 1000,
};

const VOLUME_TO_ML_FACTOR: Partial<Record<ProductQuantityInputUnit, number>> = {
  [ProductQuantityInputUnit.ML]: 1,
  [ProductQuantityInputUnit.L]: 1000,
};

const PORTION_UNITS = new Set<ProductQuantityInputUnit>([
  ProductQuantityInputUnit.SLICE,
  ProductQuantityInputUnit.PIECE,
  ProductQuantityInputUnit.PART,
  ProductQuantityInputUnit.BOTTLE,
  ProductQuantityInputUnit.SERVING,
]);

export const STOCK_EPSILON = 1e-6;

export function computeQtyNormalized(
  product: ProductQuantityContext,
  qty: number,
  qtyUnit: ProductQuantityInputUnit,
): number {
  if (qty <= 0) {
    throw new BadRequestException('qty must be greater than 0');
  }

  const massFactor = MASS_TO_G_FACTOR[qtyUnit];
  if (massFactor != null) {
    return qty * massFactor;
  }

  const volumeFactor = VOLUME_TO_ML_FACTOR[qtyUnit];
  if (volumeFactor != null) {
    return qty * volumeFactor;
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
      | PortionUnit
      | null
      | undefined;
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

export function clampNearZero(value: number, epsilon = STOCK_EPSILON): number {
  return Math.abs(value) <= epsilon ? 0 : value;
}

export function hasEnoughStock(
  availableQtyNormalized: number,
  requestedQtyNormalized: number,
  epsilon = STOCK_EPSILON,
): boolean {
  return (
    clampNearZero(availableQtyNormalized - requestedQtyNormalized, epsilon) >= 0
  );
}

export function isNearZero(value: number, epsilon = STOCK_EPSILON): boolean {
  return Math.abs(value) <= epsilon;
}
