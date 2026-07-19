import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CreateExternalMealEntryDto } from './dto/create-external-meal-entry.dto';
import { CreateInputDayItemDto } from './dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from './dto/create-input-day-items.dto';
import { UpdateExternalMealEntryDto } from './dto/update-external-meal-entry.dto';
import { UpdateInputDayItemDto } from './dto/update-input-day-item.dto';
import { SetInputDayTemplateDto } from './dto/set-input-day-template.dto';
import { ConvertTemplateItemDto } from './dto/convert-template-item.dto';
import {
  ConvertTemplateItemUseCase,
  CreateExternalMealEntryUseCase,
  CreateInputDayItemUseCase,
  CreateInputDayItemsUseCase,
  GetInputDayUseCase,
  GetInputMonthUseCase,
  GetInputWeekUseCase,
  RemoveExternalMealEntryUseCase,
  RemoveInputDayItemUseCase,
  SetManualTemplateUseCase,
  UpdateExternalMealEntryUseCase,
  UpdateInputDayItemUseCase,
} from 'src/contexts/planning/application/use-cases/input-day.use-cases';

@Controller('input-days')
export class InputDayController {
  constructor(
    private readonly getInputWeekUseCase: GetInputWeekUseCase,
    private readonly getInputMonthUseCase: GetInputMonthUseCase,
    private readonly getInputDayUseCase: GetInputDayUseCase,
    private readonly createInputDayItemUseCase: CreateInputDayItemUseCase,
    private readonly createInputDayItemsUseCase: CreateInputDayItemsUseCase,
    private readonly updateInputDayItemUseCase: UpdateInputDayItemUseCase,
    private readonly removeInputDayItemUseCase: RemoveInputDayItemUseCase,
    private readonly setManualTemplateUseCase: SetManualTemplateUseCase,
    private readonly convertTemplateItemUseCase: ConvertTemplateItemUseCase,
    private readonly createExternalMealEntryUseCase: CreateExternalMealEntryUseCase,
    private readonly updateExternalMealEntryUseCase: UpdateExternalMealEntryUseCase,
    private readonly removeExternalMealEntryUseCase: RemoveExternalMealEntryUseCase,
  ) {}

  @Get('week/:startDateLocal')
  getInputWeek(
    @Param('startDateLocal') startDateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.getInputWeekUseCase.execute(startDateLocal, timezone ?? 'UTC');
  }

  @Get('month/:dateLocal')
  getInputMonth(
    @Param('dateLocal') dateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.getInputMonthUseCase.execute(dateLocal, timezone ?? 'UTC');
  }

  @Get(':dateLocal')
  getInputDay(
    @Param('dateLocal') dateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.getInputDayUseCase.execute(dateLocal, timezone ?? 'UTC');
  }

  @Post(':dateLocal/external-entries')
  createExternalEntry(
    @Param('dateLocal') dateLocal: string,
    @Body() dto: CreateExternalMealEntryDto,
  ) {
    return this.createExternalMealEntryUseCase.execute(dateLocal, dto);
  }

  @Patch(':dateLocal/external-entries/:entryId')
  updateExternalEntry(
    @Param('dateLocal') dateLocal: string,
    @Param('entryId') entryId: string,
    @Body() dto: UpdateExternalMealEntryDto,
  ) {
    return this.updateExternalMealEntryUseCase.execute(
      dateLocal,
      +entryId,
      dto,
    );
  }

  @Delete(':dateLocal/external-entries/:entryId')
  removeExternalEntry(
    @Param('dateLocal') dateLocal: string,
    @Param('entryId') entryId: string,
  ) {
    return this.removeExternalMealEntryUseCase.execute(dateLocal, +entryId);
  }

  @Post(':dateLocal/items')
  createItem(
    @Param('dateLocal') dateLocal: string,
    @Body() createInputDayItemDto: CreateInputDayItemDto,
  ) {
    return this.createInputDayItemUseCase.execute(
      dateLocal,
      createInputDayItemDto,
    );
  }

  @Post(':dateLocal/items/bulk')
  createItems(
    @Param('dateLocal') dateLocal: string,
    @Body() createInputDayItemsDto: CreateInputDayItemsDto,
  ) {
    return this.createInputDayItemsUseCase.execute(
      dateLocal,
      createInputDayItemsDto,
    );
  }

  @Patch(':dateLocal/items/:itemId')
  updateItem(
    @Param('dateLocal') dateLocal: string,
    @Param('itemId') itemId: string,
    @Body() updateInputDayItemDto: UpdateInputDayItemDto,
  ) {
    return this.updateInputDayItemUseCase.execute(
      dateLocal,
      +itemId,
      updateInputDayItemDto,
    );
  }

  @Delete(':dateLocal/items/:itemId')
  removeItem(
    @Param('dateLocal') dateLocal: string,
    @Param('itemId') itemId: string,
  ) {
    return this.removeInputDayItemUseCase.execute(dateLocal, +itemId);
  }

  @Put(':dateLocal/template')
  setTemplate(
    @Param('dateLocal') dateLocal: string,
    @Body() dto: SetInputDayTemplateDto,
  ) {
    return this.setManualTemplateUseCase.execute(dateLocal, dto);
  }

  @Post(':dateLocal/template-items/:templateItemId/convert')
  convertTemplateItem(
    @Param('dateLocal') dateLocal: string,
    @Param('templateItemId') templateItemId: string,
    @Body() dto: ConvertTemplateItemDto,
  ) {
    return this.convertTemplateItemUseCase.execute(
      dateLocal,
      +templateItemId,
      dto,
    );
  }
}
