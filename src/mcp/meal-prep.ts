import { z } from 'zod';
import {
  id,
  name,
  page,
  productQuantity,
  qty,
  qtyUnit,
  search,
  searchRecords,
} from './schemas';
import { RegisterTool } from './tool';

const kind = z.enum(['dish', 'meal']);
const dishProduct = z
  .strictObject(productQuantity)
  .extend({ qtyUnit: qtyUnit.nullish() });
const mealItem = z.discriminatedUnion('itemType', [
  dishProduct.extend({ itemType: z.literal('product') }),
  z.strictObject({
    itemType: z.literal('dish'),
    dishId: id,
    qty: qty.describe('Number of times the dish recipe is used.'),
  }),
]);

export function registerMealPrepTools(register: RegisterTool) {
  register(
    'list_recipes',
    'Find prepared dishes or meals with their ingredient quantities and current stock availability.',
    z.strictObject({ kind, ...search }),
    async ({ kind, ...options }, api) =>
      page(searchRecords(await api(recipePath(kind)), options), options),
  );
  register(
    'save_recipe',
    'Create a dish from catalog products or a meal from dishes and products. Supply recipeId to replace an existing recipe’s name and complete set of ingredients.',
    z.strictObject({
      recipeId: id.optional(),
      recipe: z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('dish'),
          name,
          items: z.array(dishProduct).min(1),
        }),
        z.strictObject({
          kind: z.literal('meal'),
          name,
          items: z.array(mealItem).min(1),
        }),
      ]),
    }),
    ({ recipeId, recipe: { kind, ...body } }, api) =>
      recipeId
        ? api(`${recipePath(kind)}/${recipeId}`, { method: 'PATCH', body })
        : api(recipePath(kind), { method: 'POST', body }),
    { effect: 'destructive' },
  );
  register(
    'create_shopping_list_from_recipe',
    'Generate a shopping list for a dish or meal. Foody Clear calculates full package quantities from the recipe ingredients.',
    z.strictObject({ kind, recipeId: id, name: name.optional() }),
    ({ kind, recipeId, name }, api) =>
      api(`${recipePath(kind)}/${recipeId}/create-shopping-list`, {
        method: 'POST',
        body: { name },
      }),
    { effect: 'write' },
  );
}

function recipePath(recipeKind: z.output<typeof kind>) {
  return recipeKind === 'dish' ? 'meal-prep/dishes' : 'meal-prep/meals';
}
