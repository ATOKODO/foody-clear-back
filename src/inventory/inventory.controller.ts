import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { UpdateInventoryProductsDto } from './dto/update-inventory-products.dto';
import { ReconcileInventoryProductsDto } from './dto/reconcile-inventory-products.dto';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post()
  create(@Body() createInventoryDto: CreateInventoryDto) {
    return this.inventoryService.create(createInventoryDto);
  }

  @Get()
  findAll() {
    return this.inventoryService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.inventoryService.findOne(+id);
  }

  @Get(':id/products')
  findProducts(@Param('id') id: string) {
    return this.inventoryService.findProducts(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateInventoryDto: UpdateInventoryDto,
  ) {
    return this.inventoryService.update(+id, updateInventoryDto);
  }

  @Patch(':id/products/add')
  addProducts(
    @Param('id') id: string,
    @Body() updateInventoryProductsDto: UpdateInventoryProductsDto,
  ) {
    return this.inventoryService.addProducts(+id, updateInventoryProductsDto);
  }

  @Patch(':id/products/remove')
  removeProducts(
    @Param('id') id: string,
    @Body() updateInventoryProductsDto: UpdateInventoryProductsDto,
  ) {
    return this.inventoryService.removeProducts(
      +id,
      updateInventoryProductsDto,
    );
  }

  @Patch(':id/products/reconcile')
  reconcileProducts(
    @Param('id') id: string,
    @Body() reconcileInventoryProductsDto: ReconcileInventoryProductsDto,
  ) {
    return this.inventoryService.reconcileProducts(
      +id,
      reconcileInventoryProductsDto,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.inventoryService.remove(+id);
  }
}
