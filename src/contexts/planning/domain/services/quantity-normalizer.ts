import { convertToNormalizedQuantity } from 'src/shared/kernel/quantity-conversion';

const PORTION_UNITS = new Set([
  'tranche',
  'piece',
  'part',
  'bouteille',
  'portion',
]);

export type QuantityNormalizable = {
  id: number;
  quantityNormalized: number | null;
  portionCount: number | null;
  portionUnit: string | null;
  portionQuantityNormalized: number | null;
};

export class QuantityNormalizer {
  /** Converts an entered quantity to the product's normalized stock unit. */
  static computeQtyNormalized(
    product: QuantityNormalizable,
    qty: number,
    qtyUnit: string,
  ): number {
    if (qty <= 0) {
      throw new Error('qty must be greater than 0');
    }

    const normalizedQuantity = convertToNormalizedQuantity(qty, qtyUnit);
    if (normalizedQuantity != null) {
      return normalizedQuantity;
    }

    if (qtyUnit === 'unit' || qtyUnit === 'pack') {
      if (
        product.quantityNormalized == null ||
        product.quantityNormalized <= 0
      ) {
        throw new Error(
          `Product #${product.id} has no valid quantityNormalized for unit conversion`,
        );
      }

      return qty * product.quantityNormalized;
    }

    if (PORTION_UNITS.has(qtyUnit)) {
      if (!product.portionUnit || product.portionUnit !== qtyUnit) {
        throw new Error(
          `Product #${product.id} does not support portion unit ${qtyUnit}`,
        );
      }

      const normalizedPerPortion =
        product.portionQuantityNormalized ??
        (product.portionCount && product.quantityNormalized
          ? product.quantityNormalized / product.portionCount
          : null);

      if (!normalizedPerPortion || normalizedPerPortion <= 0) {
        throw new Error(
          `Product #${product.id} has no valid portionQuantityNormalized`,
        );
      }

      return qty * normalizedPerPortion;
    }

    throw new Error(`Unsupported qtyUnit: ${qtyUnit}`);
  }

  /** Converts a normalized quantity to a product package count. */
  static toProductUnits(
    product: Pick<QuantityNormalizable, 'id' | 'quantityNormalized'>,
    qtyNormalized: number,
  ): number {
    if (!qtyNormalized) {
      return 0;
    }

    if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
      throw new Error(
        `Product #${product.id} has no valid quantityNormalized for stock conversion`,
      );
    }

    return qtyNormalized / product.quantityNormalized;
  }

  /** Selects the default input unit for a product's stored quantity unit. */
  static defaultInputUnit(quantityUnit: string | null): string {
    if (
      quantityUnit === 'mg' ||
      quantityUnit === 'g' ||
      quantityUnit === 'kg'
    ) {
      return 'g';
    }

    if (quantityUnit === 'ml' || quantityUnit === 'l') {
      return 'ml';
    }

    return 'unit';
  }
}
