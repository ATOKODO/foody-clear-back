import { z } from 'zod';
import { CycleColor } from '../cycle/entities/cycle.entity';
import { ExternalMealEntryPaymentStatus } from '../input-day/enums/external-meal-entry-payment-status.enum';
import {
  date,
  id,
  name,
  nutritionValue,
  page,
  paging,
  productQuantity,
  qty,
  records,
  search,
  searchRecords,
  timestamp,
  timezone,
} from './schemas';
import { RegisterTool } from './tool';

const planningKind = z.enum(['slot', 'day-set', 'cycle', 'template']);
const inventoryIds = z
  .array(id)
  .min(1)
  .describe(
    'Source inventory IDs. Stock can be drawn from multiple inventories.',
  );
const foodInput = z.strictObject({
  ...productQuantity,
  inventoryIds,
  slotId: id.optional(),
  slotKey: name.optional(),
  occurredAt: timestamp.optional(),
});
const externalMeal = z
  .strictObject({
    name: name.max(120),
    occurredAt: timestamp,
    paymentStatus: z.enum(ExternalMealEntryPaymentStatus),
    priceAmount: z
      .number()
      .min(0.01)
      .optional()
      .describe('Required for a paid meal.'),
    nutritionValue: z.strictObject({
      energyKcal: z.number().nonnegative(),
      proteins: z.number().nonnegative().describe('Grams of protein.'),
      carbs: z.number().nonnegative().describe('Grams of carbohydrates.'),
      lipids: z.number().nonnegative().describe('Grams of fat.'),
    }),
    slotId: id.nullish(),
    slotKey: name.nullish(),
    restaurantName: name.max(120).nullish(),
    note: z.string().max(500).nullish(),
  })
  .refine(
    ({ paymentStatus, priceAmount }) =>
      paymentStatus !== ExternalMealEntryPaymentStatus.PAID ||
      priceAmount !== undefined,
    { path: ['priceAmount'], message: 'A paid meal requires a priceAmount.' },
  );
const templateItem = z.strictObject({
  slotId: id.nullish(),
  slotKey: name.optional(),
  preferredTime: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('Preferred local time in HH:MM format.'),
});
const planningDates = {
  from: date,
  to: date,
};

export function registerPlanningTools(register: RegisterTool) {
  register(
    'get_food_log',
    'Read planned and actual meals, stock-backed and external entries, and nutrition goals for a local day, week, or month. A week starts on the supplied date.',
    z.strictObject({
      dateLocal: date,
      period: z.enum(['day', 'week', 'month']).default('day'),
      timezone,
    }),
    ({ dateLocal, period, timezone }, api) => {
      const path = period === 'day' ? dateLocal : `${period}/${dateLocal}`;
      return api(`input-days/${path}`, { query: { timezone } });
    },
  );
  register(
    'log_food',
    'Record one or more catalog foods actually consumed on a day and deduct quantities from their source inventories. The backend applies the entries as one transaction.',
    z.strictObject({ dateLocal: date, items: z.array(foodInput).min(1) }),
    ({ dateLocal, items }, api) =>
      api(`input-days/${dateLocal}/items/bulk`, {
        method: 'POST',
        body: { items },
      }),
    { effect: 'destructive' },
  );
  register(
    'update_food_log_item',
    'Correct an existing food entry. Changes to the product, quantity, or inventories also adjust stock.',
    z.strictObject({
      dateLocal: date,
      itemId: id,
      changes: foodInput.partial().extend({
        dateLocal: date
          .optional()
          .describe('New local date if moving the entry.'),
        slotId: id.nullish(),
        slotKey: name.nullish(),
        occurredAt: timestamp.nullish(),
      }),
    }),
    ({ dateLocal, itemId, changes }, api) =>
      api(`input-days/${dateLocal}/items/${itemId}`, {
        method: 'PATCH',
        body: changes,
      }),
    { effect: 'destructive' },
  );
  register(
    'log_external_meal',
    'Record a meal that did not come from inventory, with macros and payment information. Supply entryId and the full meal details to edit an existing entry.',
    z.strictObject({
      dateLocal: date,
      entryId: id.optional(),
      meal: externalMeal,
    }),
    ({ dateLocal, entryId, meal }, api) => {
      const path = `input-days/${dateLocal}/external-entries`;
      return entryId
        ? api(`${path}/${entryId}`, { method: 'PATCH', body: meal })
        : api(path, { method: 'POST', body: meal });
    },
    { effect: 'destructive' },
  );
  register(
    'remove_food_log_entry',
    'Remove a logged food item or external meal. Removing a food item restores its source stock where available.',
    z.strictObject({
      dateLocal: date,
      kind: z.enum(['food', 'external']),
      entryId: id,
    }),
    ({ dateLocal, kind, entryId }, api) => {
      const collection = kind === 'food' ? 'items' : 'external-entries';
      return api(`input-days/${dateLocal}/${collection}/${entryId}`, {
        method: 'DELETE',
      });
    },
    { effect: 'destructive' },
  );
  register(
    'set_day_template',
    'Set a manual daily template for a date. Pass null to clear the manual override.',
    z.strictObject({ dateLocal: date, templateId: id.nullable() }),
    ({ dateLocal, templateId }, api) =>
      api(`input-days/${dateLocal}/template`, {
        method: 'PUT',
        body: { templateId },
      }),
    { effect: 'destructive' },
  );
  register(
    'consume_planned_item',
    'Record a planned product, dish, or meal from the day’s effective template as actual consumption, using the planned quantity and deducting stock from the selected inventories.',
    z.strictObject({ dateLocal: date, templateItemId: id, inventoryIds }),
    ({ dateLocal, templateItemId, inventoryIds }, api) =>
      api(`input-days/${dateLocal}/template-items/${templateItemId}/convert`, {
        method: 'POST',
        body: { inventoryIds },
      }),
    { effect: 'destructive' },
  );
  register(
    'list_planning_records',
    'Find slots, day sets, cycles, or daily templates by title and get their IDs.',
    z.strictObject({ kind: planningKind, ...search }),
    async ({ kind, ...options }, api) =>
      page(searchRecords(await api(kind), options), options),
  );
  register(
    'get_planning_record',
    'Get details of a slot, day set, cycle, or daily template. Template details include planned item IDs. For templates, optionally compare nutrition against a day set.',
    z
      .strictObject({
        kind: planningKind,
        recordId: id,
        compareDaySetId: id.optional(),
      })
      .refine(
        ({ kind, compareDaySetId }) =>
          kind === 'template' || compareDaySetId === undefined,
        'compareDaySetId is supported for templates.',
      ),
    ({ kind, recordId, compareDaySetId }, api) =>
      api(`${kind}/${recordId}`, {
        query: { compareDaySetId: compareDaySetId?.toString() },
      }),
  );
  register(
    'save_planning_record',
    'Create a daily template, slot, day set, or cycle. Supply recordId to update it. Changing a cycle’s duration can reschedule assignments.',
    z.strictObject({
      recordId: id.optional(),
      record: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('template'), title: name }),
        z.strictObject({
          kind: z.literal('slot'),
          title: name,
          key: name,
          sortOrder: z.int().nonnegative(),
          nutritionValues: z.array(nutritionValue).optional(),
        }),
        z.strictObject({
          kind: z.literal('day-set'),
          title: name,
          slotIds: z.array(id).optional(),
          templateId: id.nullish(),
          nutritionValues: z.array(nutritionValue).optional(),
        }),
        z.strictObject({
          kind: z.literal('cycle'),
          title: name,
          color: z.enum(CycleColor),
          durationDays: id,
          daySetOrder: z
            .array(z.int().nonnegative())
            .optional()
            .describe(
              'Day-set IDs in calendar order, with 0 for any day using cycle defaults.',
            ),
          slotIds: z.array(id).optional(),
          defaultTemplateId: id.nullish(),
          nutritionValues: z.array(nutritionValue).optional(),
        }),
      ]),
    }),
    ({ recordId, record: { kind, ...body } }, api) =>
      recordId
        ? api(`${kind}/${recordId}`, { method: 'PATCH', body })
        : api(kind, { method: 'POST', body }),
    { effect: 'destructive' },
  );
  register(
    'add_daily_template_item',
    'Plan a product, dish, or meal in a daily template. This does not deduct stock.',
    z.strictObject({
      templateId: id,
      item: z.discriminatedUnion('itemType', [
        templateItem.extend({
          itemType: z.literal('product'),
          ...productQuantity,
        }),
        templateItem.extend({ itemType: z.literal('dish'), dishId: id, qty }),
        templateItem.extend({ itemType: z.literal('meal'), mealId: id, qty }),
      ]),
    }),
    ({ templateId, item }, api) =>
      api(`template/${templateId}/items`, { method: 'POST', body: item }),
    { effect: 'write' },
  );
  register(
    'list_cycle_assignments',
    'List cycle assignments intersecting an inclusive local date range.',
    z.strictObject({ ...planningDates, ...paging }),
    async ({ from, to, ...options }, api) =>
      page(
        records(await api('cycle-assignment', { query: { from, to } })),
        options,
      ),
  );
  register(
    'assign_cycle',
    'Schedule a cycle starting on a local date. The backend derives the end date and rejects overlaps. Supply assignmentId to change an existing assignment.',
    z.strictObject({
      assignmentId: id.optional(),
      cycleId: id,
      startDateLocal: date,
    }),
    ({ assignmentId, ...body }, api) =>
      assignmentId
        ? api(`cycle-assignment/${assignmentId}`, { method: 'PATCH', body })
        : api('cycle-assignment', { method: 'POST', body }),
    { effect: 'destructive' },
  );
  register(
    'get_statistics',
    'Read the nutrition and expense timeline for an inclusive local date range, including purchases and nutrition goal progress.',
    z.strictObject({ ...planningDates, timezone }),
    (query, api) => api('statistics/timeline', { query }),
  );
  register(
    'get_product_price_history',
    'Read the price history for a catalog product over an inclusive local date range.',
    z.strictObject({ productId: id, ...planningDates, timezone }),
    ({ productId, ...query }, api) =>
      api(`statistics/product-price-history/${productId}`, { query }),
  );
}
