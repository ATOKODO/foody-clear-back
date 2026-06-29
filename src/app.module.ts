import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { ConfigModule } from '@nestjs/config';
import { CatalogModule } from './contexts/catalog/catalog.module';
import { InventoryModule } from './contexts/inventory/inventory.module';
import { PlanningModule } from './contexts/planning/planning.module';
import { ReportingModule } from './contexts/reporting/reporting.module';
import { ShoppingListModule } from './shopping-list/shopping-list.module';
import { MealPrepModule } from './meal-prep/meal-prep.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    CatalogModule,
    InventoryModule,
    PlanningModule,
    ReportingModule,
    ShoppingListModule,
    MealPrepModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
