import { TransactionContext } from 'src/shared/kernel/unit-of-work';

export type CatalogNutritionValueRecord = {
  id: number;
  nutritionKey: string | null;
  amount: number;
  unit: string | null;
  reference: string;
};

export type CatalogProductRecord = {
  id: number;
  name: string;
  quantityNormalized: number | null;
  quantityUnit: string | null;
  portionCount: number | null;
  portionUnit: string | null;
  portionQuantityNormalized: number | null;
  nutritionValues: CatalogNutritionValueRecord[];
};

export interface CatalogProductPort {
  findById(
    productId: number,
    context?: TransactionContext,
  ): Promise<CatalogProductRecord>;
}

export const CATALOG_PRODUCT_PORT = Symbol('CATALOG_PRODUCT_PORT');
