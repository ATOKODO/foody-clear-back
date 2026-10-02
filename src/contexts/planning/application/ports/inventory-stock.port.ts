import { TransactionContext } from 'src/shared/kernel/unit-of-work';

export type InventoryDescriptor = {
  inventoryId: number;
  inventoryName: string;
};

export type InventoryStockSnapshot = InventoryDescriptor & {
  qtyAvailableNormalized: number;
};

export type ProductStockAvailability = {
  productId: number;
  totalAvailableNormalized: number;
  stockByInventory: InventoryStockSnapshot[];
};

export type InventoryStockMovement = {
  inventoryId: number;
  productId: number;
  productQuantityNormalized: number | null;
  qtyNormalized: number;
};

export type BestInventoryStockMovement = {
  inventoryIds: number[];
  preferredInventoryId?: number | null;
  productId: number;
  productQuantityNormalized: number | null;
  qtyNormalized: number;
};

export type InventoryStockAllocation = {
  inventoryId: number;
  qtyNormalized: number;
};

export interface InventoryStockPort {
  listInventories(): Promise<InventoryDescriptor[]>;
  getAvailability(productIds: number[]): Promise<ProductStockAvailability[]>;
  consume(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void>;
  consumeBest(
    context: TransactionContext,
    movement: BestInventoryStockMovement,
  ): Promise<InventoryStockAllocation[]>;
  restore(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void>;
}

export const INVENTORY_STOCK_PORT = Symbol('INVENTORY_STOCK_PORT');
