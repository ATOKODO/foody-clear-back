import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { ConfigModule } from '@nestjs/config';
import { ProductModule } from './product/product.module';
import { CategoryModule } from './category/category.module';
import { NutritionValueModule } from './nutrition-value/nutrition-value.module';
import { GenericProductModule } from './generic-product/generic-product.module';
import { TagModule } from './tag/tag.module';
import { CycleModule } from './cycle/cycle.module';


@Module({
  imports: [
    ConfigModule.forRoot({isGlobal: true}),
    DatabaseModule,
    ProductModule,
    CategoryModule,
    NutritionValueModule,
    GenericProductModule,
    TagModule,
    CycleModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
