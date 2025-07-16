import { Injectable } from '@nestjs/common';
import { CreateNutritionValueDto } from './dto/create-nutrition-value.dto';
import { UpdateNutritionValueDto } from './dto/update-nutrition-value.dto';

@Injectable()
export class NutritionValueService {
  create(createNutritionValueDto: CreateNutritionValueDto) {
    return 'This action adds a new nutritionValue';
  }

  findAll() {
    return `This action returns all nutritionValue`;
  }

  findOne(id: number) {
    return `This action returns a #${id} nutritionValue`;
  }

  update(id: number, updateNutritionValueDto: UpdateNutritionValueDto) {
    return `This action updates a #${id} nutritionValue`;
  }

  remove(id: number) {
    return `This action removes a #${id} nutritionValue`;
  }
}
