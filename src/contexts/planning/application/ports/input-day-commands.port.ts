import { ConvertTemplateItemDto } from 'src/input-day/dto/convert-template-item.dto';
import { CreateInputDayItemDto } from 'src/input-day/dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from 'src/input-day/dto/create-input-day-items.dto';
import { SetInputDayTemplateDto } from 'src/input-day/dto/set-input-day-template.dto';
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
}

export const INPUT_DAY_COMMANDS_PORT = Symbol('INPUT_DAY_COMMANDS_PORT');
