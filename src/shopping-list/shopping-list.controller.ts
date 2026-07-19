import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ShoppingListService } from './shopping-list.service';
import { CreateShoppingListDto } from './dto/create-shopping-list.dto';
import { UpdateShoppingListDto } from './dto/update-shopping-list.dto';
import { CreateShoppingListItemDto } from './dto/create-shopping-list-item.dto';
import { UpdateShoppingListItemDto } from './dto/update-shopping-list-item.dto';
import { CheckAllShoppingListItemsDto } from './dto/check-all-shopping-list-items.dto';
import { ConvertShoppingListItemsDto } from './dto/convert-shopping-list-items.dto';
import { CreateShoppingListTemplateDto } from './dto/create-shopping-list-template.dto';
import { UpdateShoppingListTemplateDto } from './dto/update-shopping-list-template.dto';
import { CreateShoppingListFromTemplateDto } from './dto/create-shopping-list-from-template.dto';

@Controller('shopping-list')
export class ShoppingListController {
  constructor(private readonly shoppingListService: ShoppingListService) {}

  @Get('templates')
  findAllTemplates() {
    return this.shoppingListService.findAllTemplates();
  }

  @Get('templates/:id')
  findOneTemplate(@Param('id') id: string) {
    return this.shoppingListService.findOneTemplate(+id);
  }

  @Post('templates')
  createTemplate(@Body() dto: CreateShoppingListTemplateDto) {
    return this.shoppingListService.createTemplate(dto);
  }

  @Patch('templates/:id')
  updateTemplate(
    @Param('id') id: string,
    @Body() dto: UpdateShoppingListTemplateDto,
  ) {
    return this.shoppingListService.updateTemplate(+id, dto);
  }

  @Delete('templates/:id')
  removeTemplate(@Param('id') id: string) {
    return this.shoppingListService.removeTemplate(+id);
  }

  @Post('templates/:id/create-list')
  createFromTemplate(
    @Param('id') id: string,
    @Body() dto: CreateShoppingListFromTemplateDto,
  ) {
    return this.shoppingListService.createFromTemplate(+id, dto);
  }

  @Post()
  create(@Body() dto: CreateShoppingListDto) {
    return this.shoppingListService.create(dto);
  }

  @Get()
  findAll() {
    return this.shoppingListService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.shoppingListService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateShoppingListDto) {
    return this.shoppingListService.update(+id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.shoppingListService.remove(+id);
  }

  @Post(':id/items')
  createItem(@Param('id') id: string, @Body() dto: CreateShoppingListItemDto) {
    return this.shoppingListService.createItem(+id, dto);
  }

  @Patch(':id/items/:itemId')
  updateItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateShoppingListItemDto,
  ) {
    return this.shoppingListService.updateItem(+id, +itemId, dto);
  }

  @Delete(':id/items/:itemId')
  removeItem(@Param('id') id: string, @Param('itemId') itemId: string) {
    return this.shoppingListService.removeItem(+id, +itemId);
  }

  @Patch(':id/check-all')
  checkAll(@Param('id') id: string, @Body() dto: CheckAllShoppingListItemsDto) {
    return this.shoppingListService.checkAll(+id, dto);
  }

  @Post(':id/convert-checked')
  convertChecked(
    @Param('id') id: string,
    @Body() dto: ConvertShoppingListItemsDto,
  ) {
    return this.shoppingListService.convertChecked(+id, dto);
  }

  @Post(':id/save-template')
  saveTemplate(
    @Param('id') id: string,
    @Body() dto: CreateShoppingListTemplateDto,
  ) {
    return this.shoppingListService.saveTemplate(+id, dto);
  }
}
