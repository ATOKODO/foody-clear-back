import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { DaySetService } from './day-set.service';
import { CreateDaySetDto } from './dto/create-day-set.dto';
import { UpdateDaySetDto } from './dto/update-day-set.dto';

@Controller(['day-set', 'daySet'])
export class DaySetController {
  constructor(private readonly daySetService: DaySetService) {}

  @Post()
  create(@Body() createDaySetDto: CreateDaySetDto) {
    return this.daySetService.create(createDaySetDto);
  }

  @Get()
  findAll() {
    return this.daySetService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.daySetService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateDaySetDto: UpdateDaySetDto) {
    return this.daySetService.update(+id, updateDaySetDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.daySetService.remove(+id);
  }
}
