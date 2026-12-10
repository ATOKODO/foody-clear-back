import { z } from 'zod';
import { NutritionKey } from '../nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from '../nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from '../nutrition-value/enums/nutrition-unit.enum';
import { ProductQuantityInputUnit } from '../product/enums/product-quantity-input-unit.enum';

export const name = z.string().trim().min(1);
export const id = z.int().positive().max(2_147_483_647);
export const qty = z.number().min(0.000001);
export const qtyUnit = z
  .enum(ProductQuantityInputUnit)
  .describe(
    'Use unit for whole product packages, or specify an explicit measure such as g or ml.',
  );
export const barcode = z.string().regex(/^(?:\d{8}|\d{12,14})$/);
export const date = z.iso
  .date()
  .describe('Local calendar date in YYYY-MM-DD format.');
export const timestamp = z.iso
  .datetime({ offset: true })
  .describe('ISO 8601 timestamp with UTC offset or Z.');
export const timezone = name
  .optional()
  .describe('IANA time zone, such as Europe/Paris. Defaults to UTC.');
export const productQuantity = {
  productId: id,
  qty,
  qtyUnit: qtyUnit.optional(),
};

export const nutritionValue = z.strictObject({
  nutritionKey: z.enum(NutritionKey),
  amount: z.number().nonnegative(),
  unit: z.enum(NutritionUnit),
  reference: z.enum(NutritionReference),
});

export const paging = {
  limit: z.int().min(1).max(100).default(20),
  offset: z.int().min(0).default(0),
};

export const search = {
  query: name
    .optional()
    .describe('Case- and accent-insensitive substring in the name or title.'),
  ...paging,
};

type Paging = z.output<z.ZodObject<typeof paging>>;
type Search = z.output<z.ZodObject<typeof search>>;

export function records(data: unknown) {
  return z.array(z.record(z.string(), z.unknown())).parse(data);
}

export function searchRecords(data: unknown, { query }: Pick<Search, 'query'>) {
  const items = records(data);
  if (!query) return items;

  const normalizedQuery = normalize(query);
  return items.filter((item) => {
    const label = item.name ?? item.title;
    return (
      typeof label === 'string' && normalize(label).includes(normalizedQuery)
    );
  });
}

export function page<T>(items: T[], { limit, offset }: Paging) {
  const records = items.slice(offset, offset + limit);
  return {
    items: records,
    total: items.length,
    nextOffset:
      offset + records.length < items.length ? offset + records.length : null,
  };
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
