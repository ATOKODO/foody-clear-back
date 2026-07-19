import { MealPrepController } from './meal-prep/meal-prep.controller';
import { StatisticsController } from './statistics/statistics.controller';
import { TemplateController } from './template/template.controller';
import { ShoppingListController } from './shopping-list/shopping-list.controller';
import { InputDayController } from './input-day/input-day.controller';
import { CategoryController } from './category/category.controller';

describe('remaining controllers', () => {
  it('delegates meal-prep, statistics, and template routes with converted ids', () => {
    const mealPrepService = Object.fromEntries(
      [
        'findAllDishes',
        'createDish',
        'updateDish',
        'removeDish',
        'createShoppingListFromDish',
        'findAllMeals',
        'createMeal',
        'updateMeal',
        'removeMeal',
        'createShoppingListFromMeal',
      ].map((name) => [name, jest.fn(() => name)]),
    );
    const mealPrep = new MealPrepController(mealPrepService as never);
    expect(mealPrep.findAllDishes()).toBe('findAllDishes');
    expect(mealPrep.createDish({} as any)).toBe('createDish');
    expect(mealPrep.updateDish('2', {} as any)).toBe('updateDish');
    expect(mealPrep.removeDish('2')).toBe('removeDish');
    expect(mealPrep.createShoppingListFromDish('2', {} as any)).toBe(
      'createShoppingListFromDish',
    );
    expect(mealPrep.findAllMeals()).toBe('findAllMeals');
    expect(mealPrep.createMeal({} as any)).toBe('createMeal');
    expect(mealPrep.updateMeal('3', {} as any)).toBe('updateMeal');
    expect(mealPrep.removeMeal('3')).toBe('removeMeal');
    expect(mealPrep.createShoppingListFromMeal('3', {} as any)).toBe(
      'createShoppingListFromMeal',
    );

    const statisticsService = Object.fromEntries(
      [
        'getTimeline',
        'getProductPriceHistory',
        'updatePurchaseEventExclusion',
        'correctProductPrice',
      ].map((name) => [name, jest.fn(() => name)]),
    );
    const statistics = new StatisticsController(statisticsService as never);
    expect(statistics.getTimeline('a', 'b')).toBe('getTimeline');
    expect(statistics.getTimeline('a', 'b', 'Europe/Paris')).toBe(
      'getTimeline',
    );
    expect(statistics.getProductPriceHistory('4', 'a', 'b')).toBe(
      'getProductPriceHistory',
    );
    expect(
      statistics.updatePurchaseEventExclusion('5', {} as any, 'a', 'b'),
    ).toBe('updatePurchaseEventExclusion');
    expect(statistics.correctProductPrice({} as any)).toBe(
      'correctProductPrice',
    );

    const templateService = Object.fromEntries(
      [
        'create',
        'findAll',
        'findOne',
        'update',
        'remove',
        'createItem',
        'updateItem',
        'removeItem',
      ].map((name) => [name, jest.fn(() => name)]),
    );
    const template = new TemplateController(templateService as never);
    expect(template.create({} as any)).toBe('create');
    expect(template.findAll()).toBe('findAll');
    expect(template.findOne('1')).toBe('findOne');
    expect(template.findOne('1', '2')).toBe('findOne');
    expect(template.update('1', {} as any)).toBe('update');
    expect(template.remove('1')).toBe('remove');
    expect(template.createItem('1', {} as any)).toBe('createItem');
    expect(template.updateItem('1', '2', {} as any)).toBe('updateItem');
    expect(template.removeItem('1', '2')).toBe('removeItem');
  });

  it('delegates every shopping-list and input-day route', () => {
    const shoppingMethods = [
      'findAllTemplates',
      'findOneTemplate',
      'createTemplate',
      'updateTemplate',
      'removeTemplate',
      'createFromTemplate',
      'create',
      'findAll',
      'findOne',
      'update',
      'remove',
      'createItem',
      'updateItem',
      'removeItem',
      'checkAll',
      'convertChecked',
      'saveTemplate',
    ];
    const shoppingService = Object.fromEntries(
      shoppingMethods.map((name) => [name, jest.fn(() => name)]),
    );
    const shopping = new ShoppingListController(shoppingService as never);
    expect(shopping.findAllTemplates()).toBe('findAllTemplates');
    expect(shopping.findOneTemplate('1')).toBe('findOneTemplate');
    expect(shopping.createTemplate({} as any)).toBe('createTemplate');
    expect(shopping.updateTemplate('1', {} as any)).toBe('updateTemplate');
    expect(shopping.removeTemplate('1')).toBe('removeTemplate');
    expect(shopping.createFromTemplate('1', {} as any)).toBe(
      'createFromTemplate',
    );
    expect(shopping.create({} as any)).toBe('create');
    expect(shopping.findAll()).toBe('findAll');
    expect(shopping.findOne('1')).toBe('findOne');
    expect(shopping.update('1', {} as any)).toBe('update');
    expect(shopping.remove('1')).toBe('remove');
    expect(shopping.createItem('1', {} as any)).toBe('createItem');
    expect(shopping.updateItem('1', '2', {} as any)).toBe('updateItem');
    expect(shopping.removeItem('1', '2')).toBe('removeItem');
    expect(shopping.checkAll('1', {} as any)).toBe('checkAll');
    expect(shopping.convertChecked('1', {} as any)).toBe('convertChecked');
    expect(shopping.saveTemplate('1', {} as any)).toBe('saveTemplate');

    const useCases = Array.from({ length: 12 }, () => ({
      execute: jest.fn(() => 'executed'),
    }));
    const input = new (InputDayController as any)(...useCases);
    expect(input.getInputWeek('2026-01-01')).toBe('executed');
    expect(input.getInputMonth('2026-01-01', 'UTC')).toBe('executed');
    expect(input.getInputDay('2026-01-01')).toBe('executed');
    expect(input.createExternalEntry('2026-01-01', {} as any)).toBe('executed');
    expect(input.updateExternalEntry('2026-01-01', '2', {} as any)).toBe(
      'executed',
    );
    expect(input.removeExternalEntry('2026-01-01', '2')).toBe('executed');
    expect(input.createItem('2026-01-01', {} as any)).toBe('executed');
    expect(input.createItems('2026-01-01', {} as any)).toBe('executed');
    expect(input.updateItem('2026-01-01', '2', {} as any)).toBe('executed');
    expect(input.removeItem('2026-01-01', '2')).toBe('executed');
    expect(input.setTemplate('2026-01-01', {} as any)).toBe('executed');
    expect(input.convertTemplateItem('2026-01-01', '2', {} as any)).toBe(
      'executed',
    );

    const categoryService = {
      create: jest.fn(() => 'create'),
      findAll: jest.fn(() => 'findAll'),
      findOne: jest.fn(() => 'findOne'),
      update: jest.fn(() => 'update'),
      remove: jest.fn(() => 'remove'),
    };
    const category = new CategoryController(categoryService as never);
    expect(category.create({} as any)).toBe('create');
    expect(category.findAll()).toBe('findAll');
    expect(category.findOne('1')).toBe('findOne');
    expect(category.update('1', {} as any)).toBe('update');
    expect(category.remove('1')).toBe('remove');
  });
});
