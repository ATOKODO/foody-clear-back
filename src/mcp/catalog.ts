import { z } from 'zod';
import { PortionUnit } from '../product/enums/portion-unit.enum';
import { ProductPriceUnit } from '../product/enums/product-price-unit.enum';
import { ProductUnitType } from '../product/enums/product-unit-type.enum';
import { QuantityUnit } from '../product/enums/quantity-unit.enum';
import {
  barcode,
  id,
  name,
  nutritionValue,
  page,
  qty,
  search,
  searchRecords,
  timestamp,
} from './schemas';
import { RegisterTool } from './tool';

const product = z.strictObject({
  name,
  barcode: name.optional(),
  categoryId: id.optional(),
  tagIds: z.array(id).optional(),
  genericProductId: id.nullish(),
  unitType: z.enum(ProductUnitType),
  quantityPerUnit: qty.describe('Amount in one package or product unit.'),
  quantityUnit: z.enum(QuantityUnit),
  portionCount: id.optional(),
  portionUnit: z.enum(PortionUnit).optional(),
  portionQuantityNormalized: qty.optional(),
  price: z.number().nonnegative().optional(),
  priceUnit: z.enum(ProductPriceUnit).optional(),
  priceEffectiveFrom: timestamp.optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
  memo: z.string().optional(),
  nutritionValuesCreated: z.array(nutritionValue).optional(),
});

const organizationKind = z.enum(['category', 'tag', 'generic-product']);
const organizationRecord = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('category'),
    name,
    warnBeforeDays: z.int().nonnegative().optional(),
    recentlyExpiredDays: z.int().nonnegative().optional(),
    minQuantity: z.int().nonnegative().optional(),
  }),
  z.strictObject({
    kind: z.literal('tag'),
    name,
  }),
  z.strictObject({
    kind: z.literal('generic-product'),
    name,
    minQuantityUnit: z.number().nonnegative().optional(),
    minQuantityUnitType: z.enum(PortionUnit).nullish(),
    minQuantityMetric: z.number().nonnegative().optional(),
    minQuantityMetricType: z.enum(QuantityUnit).nullish(),
  }),
]);
const organizationDefaults = {
  category: { warnBeforeDays: 0, recentlyExpiredDays: 0, minQuantity: 0 },
  tag: {},
  'generic-product': { minQuantityUnit: 0, minQuantityMetric: 0 },
};

export function registerCatalogTools(register: RegisterTool) {
  register(
    'search_products',
    'Search the local catalog by product name or exact barcode. Use the returned product IDs in stock, shopping, recipes, and food logs.',
    z.strictObject({ ...search, barcode: name.optional() }),
    async ({ barcode, ...options }, api) => {
      const products = searchRecords(await api('product'), options);
      return page(
        barcode
          ? products.filter((product) => product.barcode === barcode)
          : products,
        options,
      );
    },
  );
  register(
    'get_product',
    'Read one local product, including package size, portions, current price, and nutrition values.',
    z.strictObject({ productId: id }),
    ({ productId }, api) => api(`product/${productId}`),
  );
  register(
    'lookup_barcode',
    'Look up an 8-, 12-, 13-, or 14-digit barcode on Open Food Facts through the backend. A lookup does not save to the catalog.',
    z.strictObject({ barcode }),
    ({ barcode }, api) => api(`open-food-facts/products/${barcode}`),
    { external: true },
  );
  register(
    'get_catalog_metadata',
    'Read supported quantity units or nutrition keys and their allowed units.',
    z.strictObject({ kind: z.enum(['quantity-units', 'nutrition-keys']) }),
    ({ kind }, api) => api(`meta/${kind}`),
  );
  register(
    'list_catalog_organization',
    'List or search categories, tags, or generic products to find IDs for product creation and editing.',
    z.strictObject({ kind: organizationKind, ...search }),
    async ({ kind, ...options }, api) =>
      page(searchRecords(await api(kind), options), options),
  );
  register(
    'save_catalog_organization',
    'Create a category, tag, or generic product. Stock and expiry thresholds default to zero on creation. Supply recordId to update an existing record.',
    z.strictObject({ record: organizationRecord, recordId: id.optional() }),
    ({ record: { kind, ...body }, recordId }, api) =>
      recordId
        ? api(`${kind}/${recordId}`, { method: 'PATCH', body })
        : api(kind, {
            method: 'POST',
            body: { ...organizationDefaults[kind], ...body },
          }),
    { effect: 'destructive' },
  );
  register(
    'create_product',
    'Create a catalog product with its package size, optional price, and optional nutrition per 100 g or 100 ml. Creating a product does not add stock.',
    product,
    (body, api) => api('product', { method: 'POST', body }),
    { effect: 'write' },
  );
  register(
    'update_product',
    'Update specified fields of an existing product. Obtain nutrition row IDs with foody_get_product before updating or removing nutrition values.',
    z.strictObject({
      productId: id,
      changes: product
        .omit({ tagIds: true })
        .partial()
        .extend({
          clearCategory: z.boolean().optional(),
          tagIdsToAdd: z.array(id).min(1).optional(),
          tagIdsToRemove: z.array(id).min(1).optional(),
          nutritionValuesUpdated: z
            .array(nutritionValue.partial().extend({ id }))
            .optional(),
          nutritionValueIdsToRemove: z.array(id).optional(),
        }),
    }),
    ({ productId, changes }, api) =>
      api(`product/${productId}`, { method: 'PATCH', body: changes }),
    { effect: 'destructive' },
  );
}
