import { Module } from '@nestjs/common';
import { InventoryModule as LegacyInventoryModule } from 'src/inventory/inventory.module';

@Module({
  imports: [LegacyInventoryModule],
})
export class InventoryModule {}
