import { Product } from 'src/product/entities/product.entity';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { InputDayService } from './input-day.service';

describe('InputDayService', () => {
  let service: InputDayService;

  const buildProduct = (overrides: Partial<Product> = {}): Product =>
    ({
      id: 10,
      quantityNormalized: 200,
      portionUnit: PortionUnit.SLICE,
      portionQuantityNormalized: 50,
      portionCount: 4,
      ...overrides,
    }) as Product;

  beforeEach(() => {
    service = new InputDayService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  it('should keep portion conversion working with stored portionQuantityNormalized', () => {
    const qtyNormalized = (service as any).computeQtyNormalized(
      buildProduct(),
      2,
      ProductQuantityInputUnit.SLICE,
    );

    expect(qtyNormalized).toBe(100);
  });

  it('should keep portion conversion working with the portionCount fallback', () => {
    const qtyNormalized = (service as any).computeQtyNormalized(
      buildProduct({
        portionQuantityNormalized: null,
      }),
      2,
      ProductQuantityInputUnit.SLICE,
    );

    expect(qtyNormalized).toBe(100);
  });

  it('should fall back to insertedAt when occurredAt is missing', () => {
    const insertedAt = new Date('2026-03-07T08:30:00.000Z');

    const resolved = (service as any).resolveOccurredAt({
      occurredAt: null,
      insertedAt,
    });

    expect(resolved).toEqual(insertedAt);
  });

  it('should prefer the linked slot key over the raw slotKey override', () => {
    const slotKey = (service as any).resolveStoredSlotKey({
      slot: { key: 'breakfast' },
      slotKey: 'legacy-slot',
    });

    expect(slotKey).toBe('breakfast');
  });

  it('should resolve slots from the business datetime', () => {
    const resolved = (service as any).resolveSlotForDateTime(
      new Date('2026-03-07T08:30:00.000Z'),
      [
        {
          slotId: 1,
          slotKey: 'breakfast',
          title: 'Breakfast',
          sortOrder: 1,
          startTime: '07:00:00',
          endTime: '10:00:00',
          nutritionValue: null,
        },
        {
          slotId: 2,
          slotKey: 'lunch',
          title: 'Lunch',
          sortOrder: 2,
          startTime: '12:00:00',
          endTime: '14:00:00',
          nutritionValue: null,
        },
      ],
      'UTC',
    );

    expect(resolved?.slotKey).toBe('breakfast');
  });

  it('should lock only the base item row when loading an item for update', async () => {
    const query = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({ id: 6 }),
    };
    const repo = {
      createQueryBuilder: jest.fn().mockReturnValue(query),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue(repo),
    };

    const result = await (service as any).findItemOrFail(6, manager, true);

    expect(result).toEqual({ id: 6 });
    expect(query.setLock).toHaveBeenCalledWith(
      'pessimistic_write',
      undefined,
      ['item'],
    );
  });
});
