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
});
