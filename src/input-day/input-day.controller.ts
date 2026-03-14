import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InputDayService } from './input-day.service';
import { CreateInputDayItemDto } from './dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from './dto/create-input-day-items.dto';
import { UpdateInputDayItemDto } from './dto/update-input-day-item.dto';

@Controller('input-days')
export class InputDayController {
  constructor(private readonly inputDayService: InputDayService) {}

  @Get('week/:startDateLocal')
  getInputWeek(
    @Param('startDateLocal') startDateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.inputDayService.getInputWeek(startDateLocal, timezone ?? 'UTC');
  }

  @Get('month/:dateLocal')
  getInputMonth(@Param('dateLocal') dateLocal: string, @Query('timezone') timezone?: string) {
    return this.inputDayService.getInputMonth(dateLocal, timezone ?? 'UTC');
  }

  @Get(':dateLocal')
  getInputDay(@Param('dateLocal') dateLocal: string, @Query('timezone') timezone?: string) {
    return this.inputDayService.getInputDay(dateLocal, timezone ?? 'UTC');
  }

  @Post(':dateLocal/items')
  createItem(
    @Param('dateLocal') dateLocal: string,
    @Body() createInputDayItemDto: CreateInputDayItemDto,
  ) {
    return this.inputDayService.createItem(dateLocal, createInputDayItemDto);
  }

  @Post(':dateLocal/items/bulk')
  createItems(
    @Param('dateLocal') dateLocal: string,
    @Body() createInputDayItemsDto: CreateInputDayItemsDto,
  ) {
    return this.inputDayService.createItems(dateLocal, createInputDayItemsDto);
  }

  @Patch(':dateLocal/items/:itemId')
  updateItem(
    @Param('dateLocal') dateLocal: string,
    @Param('itemId') itemId: string,
    @Body() updateInputDayItemDto: UpdateInputDayItemDto,
  ) {
    return this.inputDayService.updateItem(dateLocal, +itemId, updateInputDayItemDto);
  }

  @Delete(':dateLocal/items/:itemId')
  removeItem(@Param('dateLocal') dateLocal: string, @Param('itemId') itemId: string) {
    return this.inputDayService.removeItem(dateLocal, +itemId);
  }
}
