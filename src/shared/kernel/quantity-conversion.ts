const NORMALIZED_QUANTITY_FACTORS: Readonly<Record<string, number>> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
  ml: 1,
  l: 1000,
};

/** Shared tolerance for normalized stock quantity comparisons. */
export const NORMALIZED_QUANTITY_EPSILON = 1e-6;

/** Converts a mass or volume quantity to the application's normalized base unit. */
export function convertToNormalizedQuantity(
  quantity: number,
  unit: string,
): number | null {
  const factor = NORMALIZED_QUANTITY_FACTORS[unit];
  return factor == null ? null : quantity * factor;
}

/** Clamps normalized floating-point residue close to zero. */
export function clampNormalizedQuantity(
  value: number,
  epsilon = NORMALIZED_QUANTITY_EPSILON,
): number {
  return Math.abs(value) <= epsilon ? 0 : value;
}

/** Checks normalized stock sufficiency with floating-point tolerance. */
export function hasEnoughNormalizedQuantity(
  available: number,
  requested: number,
  epsilon = NORMALIZED_QUANTITY_EPSILON,
): boolean {
  return clampNormalizedQuantity(available - requested, epsilon) >= 0;
}

/** Checks whether a normalized quantity is effectively zero. */
export function isNormalizedQuantityNearZero(
  value: number,
  epsilon = NORMALIZED_QUANTITY_EPSILON,
): boolean {
  return Math.abs(value) <= epsilon;
}
