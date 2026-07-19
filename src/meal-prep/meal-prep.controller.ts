import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CreateMealPrepShoppingListDto } from './dto/create-meal-prep-shopping-list.dto';
import { CreatePreparedDishDto } from './dto/create-prepared-dish.dto';
import { CreatePreparedMealDto } from './dto/create-prepared-meal.dto';
import { UpdatePreparedDishDto } from './dto/update-prepared-dish.dto';
import { UpdatePreparedMealDto } from './dto/update-prepared-meal.dto';
import { MealPrepService } from './meal-prep.service';

@Controller('meal-prep')
export class MealPrepController {
  constructor(private readonly mealPrepService: MealPrepService) {}

  @Get('dishes')
  findAllDishes() {
    return this.mealPrepService.findAllDishes();
  }

  @Post('dishes')
  createDish(@Body() dto: CreatePreparedDishDto) {
    return this.mealPrepService.createDish(dto);
  }

  @Patch('dishes/:id')
  updateDish(@Param('id') id: string, @Body() dto: UpdatePreparedDishDto) {
    return this.mealPrepService.updateDish(+id, dto);
  }

  @Delete('dishes/:id')
  removeDish(@Param('id') id: string) {
    return this.mealPrepService.removeDish(+id);
  }

  @Post('dishes/:id/create-shopping-list')
  createShoppingListFromDish(
    @Param('id') id: string,
    @Body() dto: CreateMealPrepShoppingListDto,
  ) {
    return this.mealPrepService.createShoppingListFromDish(+id, dto);
  }

  @Get('meals')
  findAllMeals() {
    return this.mealPrepService.findAllMeals();
  }

  @Post('meals')
  createMeal(@Body() dto: CreatePreparedMealDto) {
    return this.mealPrepService.createMeal(dto);
  }

  @Patch('meals/:id')
  updateMeal(@Param('id') id: string, @Body() dto: UpdatePreparedMealDto) {
    return this.mealPrepService.updateMeal(+id, dto);
  }

  @Delete('meals/:id')
  removeMeal(@Param('id') id: string) {
    return this.mealPrepService.removeMeal(+id);
  }

  @Post('meals/:id/create-shopping-list')
  createShoppingListFromMeal(
    @Param('id') id: string,
    @Body() dto: CreateMealPrepShoppingListDto,
  ) {
    return this.mealPrepService.createShoppingListFromMeal(+id, dto);
  }
}
