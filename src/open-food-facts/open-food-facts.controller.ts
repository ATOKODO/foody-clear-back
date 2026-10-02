import { Controller, Get, Param } from '@nestjs/common';
import { OpenFoodFactsService } from './open-food-facts.service';

@Controller('open-food-facts/products')
export class OpenFoodFactsController {
  constructor(private readonly foodFacts: OpenFoodFactsService) {}

  @Get(':barcode')
  lookup(@Param('barcode') barcode: string) {
    return this.foodFacts.lookup(barcode);
  }
}
