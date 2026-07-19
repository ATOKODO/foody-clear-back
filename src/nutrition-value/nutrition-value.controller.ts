import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { NutritionValueService } from './nutrition-value.service';
import { CreateNutritionValueDto } from './dto/create-nutrition-value.dto';
import { UpdateNutritionValueDto } from './dto/update-nutrition-value.dto';

@Controller('nutrition-value')
export class NutritionValueController {
  constructor(private readonly nutritionValueService: NutritionValueService) {}

  @Post()
  create(@Body() createNutritionValueDto: CreateNutritionValueDto) {
    return this.nutritionValueService.create(createNutritionValueDto);
  }

  @Get()
  findAll() {
    return this.nutritionValueService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.nutritionValueService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateNutritionValueDto: UpdateNutritionValueDto,
  ) {
    return this.nutritionValueService.update(+id, updateNutritionValueDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.nutritionValueService.remove(+id);
  }
}
