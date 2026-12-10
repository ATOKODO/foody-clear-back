import { z } from 'zod';
import { PurchaseAccountingMode } from '../inventory/enums/purchase-accounting-mode.enum';
import {
  id,
  name,
  page,
  paging,
  productQuantity,
  qty,
  qtyUnit,
  records,
  search,
  searchRecords,
} from './schemas';
import { RegisterTool } from './tool';

const listKind = z.enum(['list', 'template']);
const shoppingItem = z
  .strictObject(productQuantity)
  .extend({ qtyUnit: qtyUnit.nullish() });
const purchase = z.strictObject({
  ...productQuantity,
  purchaseAccountingMode: z
    .enum(PurchaseAccountingMode)
    .optional()
    .describe(
      'Use paid for a purchase, free for gifts, or excluded for stock outside expense tracking.',
    ),
});

export function registerShoppingTools(register: RegisterTool) {
  register(
    'list_inventories',
    'Find inventory IDs by name and see each inventory’s product count.',
    z.strictObject(search),
    async (options, api) =>
      page(searchRecords(await api('inventory'), options), options),
  );
  register(
    'get_inventory_stock',
    'Read stock rows in one inventory, optionally for a specific catalog product. Results include normalized quantities and product units.',
    z.strictObject({ inventoryId: id, productId: id.optional(), ...paging }),
    async ({ inventoryId, productId, ...options }, api) => {
      const stock = records(await api(`inventory/${inventoryId}/products`));
      return page(
        productId ? stock.filter((row) => row.productId === productId) : stock,
        options,
      );
    },
  );
  register(
    'create_inventory',
    'Create a named inventory, optionally with initial stock. For initial stock choose how it should count toward purchase statistics.',
    z.strictObject({ name, products: z.array(purchase).min(1).optional() }),
    (body, api) => api('inventory', { method: 'POST', body }),
    { effect: 'write' },
  );
  register(
    'add_inventory_stock',
    'Add one or more quantities to an inventory. By default Foody Clear accounts for additions as purchases when price data is available.',
    z.strictObject({ inventoryId: id, products: z.array(purchase).min(1) }),
    ({ inventoryId, products }, api) =>
      api(`inventory/${inventoryId}/products/add`, {
        method: 'PATCH',
        body: { products },
      }),
    { effect: 'write' },
  );
  register(
    'remove_inventory_stock',
    'Deduct specified quantities from an inventory for corrections, waste, or other removals. For food consumption use foody_log_food to track both nutrition and stock.',
    z.strictObject({
      inventoryId: id,
      products: z.array(z.strictObject(productQuantity)).min(1),
    }),
    ({ inventoryId, products }, api) =>
      api(`inventory/${inventoryId}/products/remove`, {
        method: 'PATCH',
        body: { products },
      }),
    { effect: 'destructive' },
  );
  register(
    'list_shopping_lists',
    'Find shopping lists or reusable shopping templates by name and get their IDs.',
    z.strictObject({ kind: listKind.default('list'), ...search }),
    async ({ kind, ...options }, api) =>
      page(searchRecords(await api(shoppingPath(kind)), options), options),
  );
  register(
    'get_shopping_list',
    'Get a shopping list with line IDs and checked state, or read the contents of a reusable shopping template.',
    z.strictObject({ kind: listKind.default('list'), listId: id }),
    ({ kind, listId }, api) => api(`${shoppingPath(kind)}/${listId}`),
  );
  register(
    'create_shopping_list',
    'Create an empty shopping list or fill it with unchecked quantities of local catalog products in one request.',
    z.strictObject({ name, items: z.array(shoppingItem).min(1).optional() }),
    (body, api) => api('shopping-list', { method: 'POST', body }),
    { effect: 'write' },
  );
  register(
    'add_shopping_item',
    'Add one unchecked catalog item to an existing shopping list.',
    z.strictObject({ listId: id, ...shoppingItem.shape }),
    ({ listId, ...body }, api) =>
      api(`shopping-list/${listId}/items`, { method: 'POST', body }),
    { effect: 'write' },
  );
  register(
    'update_shopping_item',
    'Change a shopping line quantity or mark it checked/unchecked. Setting checked does not transfer stock.',
    z
      .strictObject({
        listId: id,
        itemId: id,
        qty: qty.optional(),
        qtyUnit: qtyUnit.nullish(),
        checked: z.boolean().optional(),
      })
      .refine(
        ({ qty, qtyUnit, checked }) =>
          qty !== undefined || qtyUnit !== undefined || checked !== undefined,
        'Provide a quantity, unit, or checked state.',
      ),
    ({ listId, itemId, ...body }, api) =>
      api(`shopping-list/${listId}/items/${itemId}`, { method: 'PATCH', body }),
    { effect: 'destructive' },
  );
  register(
    'remove_shopping_item',
    'Remove a line from a shopping list before it has been transferred to stock.',
    z.strictObject({ listId: id, itemId: id }),
    ({ listId, itemId }, api) =>
      api(`shopping-list/${listId}/items/${itemId}`, { method: 'DELETE' }),
    { effect: 'destructive' },
  );
  register(
    'stock_checked_shopping_items',
    'Transfer all checked lines to the selected inventory and remove those lines from the shopping list. Foody Clear records purchases and deletes the list if no lines remain.',
    z.strictObject({ listId: id, inventoryId: id }),
    ({ listId, inventoryId }, api) =>
      api(`shopping-list/${listId}/convert-checked`, {
        method: 'POST',
        body: { inventoryId },
      }),
    { effect: 'destructive' },
  );
  register(
    'save_shopping_template',
    'Copy the current items from a shopping list to a named reusable template.',
    z.strictObject({ listId: id, name }),
    ({ listId, name }, api) =>
      api(`shopping-list/${listId}/save-template`, {
        method: 'POST',
        body: { name },
      }),
    { effect: 'write' },
  );
  register(
    'create_shopping_list_from_template',
    'Create a fresh shopping list from an existing shopping template, optionally giving the new list a different name.',
    z.strictObject({ templateId: id, name: name.optional() }),
    ({ templateId, name }, api) =>
      api(`shopping-list/templates/${templateId}/create-list`, {
        method: 'POST',
        body: { name },
      }),
    { effect: 'write' },
  );
}

function shoppingPath(kind: z.output<typeof listKind>) {
  return kind === 'list' ? 'shopping-list' : 'shopping-list/templates';
}
