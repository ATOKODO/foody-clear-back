import { ConvertTemplateItemDto } from 'src/input-day/dto/convert-template-item.dto';
import { CreateExternalMealEntryDto } from 'src/input-day/dto/create-external-meal-entry.dto';
import { CreateInputDayItemDto } from 'src/input-day/dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from 'src/input-day/dto/create-input-day-items.dto';
import { SetInputDayTemplateDto } from 'src/input-day/dto/set-input-day-template.dto';
import { UpdateExternalMealEntryDto } from 'src/input-day/dto/update-external-meal-entry.dto';
import { UpdateInputDayItemDto } from 'src/input-day/dto/update-input-day-item.dto';

export interface InputDayCommandsPort {
  setTemplate(dateLocal: string, dto: SetInputDayTemplateDto): Promise<unknown>;
  convertTemplateItem(
    dateLocal: string,
    templateItemId: number,
    dto: ConvertTemplateItemDto,
  ): Promise<unknown>;
  createItem(dateLocal: string, dto: CreateInputDayItemDto): Promise<unknown>;
  createItems(dateLocal: string, dto: CreateInputDayItemsDto): Promise<unknown>;
  updateItem(
    dateLocal: string,
    itemId: number,
    dto: UpdateInputDayItemDto,
  ): Promise<unknown>;
  removeItem(dateLocal: string, itemId: number): Promise<void>;
  createExternalEntry(
    dateLocal: string,
    dto: CreateExternalMealEntryDto,
  ): Promise<unknown>;
  updateExternalEntry(
    dateLocal: string,
    entryId: number,
    dto: UpdateExternalMealEntryDto,
  ): Promise<unknown>;
  removeExternalEntry(dateLocal: string, entryId: number): Promise<void>;
}

export const INPUT_DAY_COMMANDS_PORT = Symbol('INPUT_DAY_COMMANDS_PORT');
