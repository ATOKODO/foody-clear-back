const MASS_TO_G_FACTOR: Partial<Record<string, number>> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
};

const VOLUME_TO_ML_FACTOR: Partial<Record<string, number>> = {
  ml: 1,
  l: 1000,
};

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
  static computeQtyNormalized(
    product: QuantityNormalizable,
    qty: number,
    qtyUnit: string,
  ): number {
    if (qty <= 0) {
      throw new Error('qty must be greater than 0');
    }

    const massFactor = MASS_TO_G_FACTOR[qtyUnit];
    if (massFactor != null) {
      return qty * massFactor;
    }

    const volumeFactor = VOLUME_TO_ML_FACTOR[qtyUnit];
    if (volumeFactor != null) {
      return qty * volumeFactor;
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

  static clampNearZero(value: number, epsilon = 1e-6): number {
    return Math.abs(value) <= epsilon ? 0 : value;
  }

  static hasEnoughStock(
    availableQtyNormalized: number,
    requestedQtyNormalized: number,
    epsilon = 1e-6,
  ): boolean {
    return (
      QuantityNormalizer.clampNearZero(
        availableQtyNormalized - requestedQtyNormalized,
        epsilon,
      ) >= 0
    );
  }

  static isNearZero(value: number, epsilon = 1e-6): boolean {
    return Math.abs(value) <= epsilon;
  }
}
