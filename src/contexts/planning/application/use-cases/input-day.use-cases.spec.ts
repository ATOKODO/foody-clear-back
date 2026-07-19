import {
  ConvertTemplateItemUseCase,
  CreateExternalMealEntryUseCase,
  CreateInputDayItemUseCase,
  CreateInputDayItemsUseCase,
  GetInputDayUseCase,
  GetInputMonthUseCase,
  GetInputWeekUseCase,
  RemoveExternalMealEntryUseCase,
  RemoveInputDayItemUseCase,
  SetManualTemplateUseCase,
  UpdateExternalMealEntryUseCase,
  UpdateInputDayItemUseCase,
} from './input-day.use-cases';

describe('input-day application use cases', () => {
  it('delegates read-model use cases', async () => {
    const readModel = {
      getInputDay: jest.fn().mockResolvedValue('day'),
      getInputWeek: jest.fn().mockResolvedValue('week'),
      getInputMonth: jest.fn().mockResolvedValue('month'),
    };
    await expect(
      new GetInputDayUseCase(readModel).execute('2026-01-01', 'UTC'),
    ).resolves.toBe('day');
    await expect(
      new GetInputWeekUseCase(readModel).execute('2026-01-01', 'UTC'),
    ).resolves.toBe('week');
    await expect(
      new GetInputMonthUseCase(readModel).execute('2026-01-01', 'UTC'),
    ).resolves.toBe('month');
  });

  it('delegates every command use case with its parameters', async () => {
    const commands = {
      setTemplate: jest.fn().mockResolvedValue('template'),
      convertTemplateItem: jest.fn().mockResolvedValue('converted'),
      createItem: jest.fn().mockResolvedValue('item'),
      createItems: jest.fn().mockResolvedValue(['items']),
      updateItem: jest.fn().mockResolvedValue('updated'),
      removeItem: jest.fn().mockResolvedValue(undefined),
      createExternalEntry: jest.fn().mockResolvedValue('external'),
      updateExternalEntry: jest.fn().mockResolvedValue('external-updated'),
      removeExternalEntry: jest.fn().mockResolvedValue(undefined),
    };
    await expect(
      new SetManualTemplateUseCase(commands).execute('d', {} as any),
    ).resolves.toBe('template');
    await expect(
      new ConvertTemplateItemUseCase(commands).execute('d', 1, {} as any),
    ).resolves.toBe('converted');
    await expect(
      new CreateInputDayItemUseCase(commands).execute('d', {} as any),
    ).resolves.toBe('item');
    await expect(
      new CreateInputDayItemsUseCase(commands).execute('d', {} as any),
    ).resolves.toEqual(['items']);
    await expect(
      new UpdateInputDayItemUseCase(commands).execute('d', 1, {} as any),
    ).resolves.toBe('updated');
    await expect(
      new RemoveInputDayItemUseCase(commands).execute('d', 1),
    ).resolves.toBeUndefined();
    await expect(
      new CreateExternalMealEntryUseCase(commands).execute('d', {} as any),
    ).resolves.toBe('external');
    await expect(
      new UpdateExternalMealEntryUseCase(commands).execute('d', 1, {} as any),
    ).resolves.toBe('external-updated');
    await expect(
      new RemoveExternalMealEntryUseCase(commands).execute('d', 1),
    ).resolves.toBeUndefined();
  });
});
