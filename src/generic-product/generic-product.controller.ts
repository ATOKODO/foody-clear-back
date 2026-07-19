import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { GenericProductService } from './generic-product.service';
import { CreateGenericProductDto } from './dto/create-generic-product.dto';
import { UpdateGenericProductDto } from './dto/update-generic-product.dto';

@Controller('generic-product')
export class GenericProductController {
  constructor(private readonly genericProductService: GenericProductService) {}

  @Post()
  create(@Body() createGenericProductDto: CreateGenericProductDto) {
    return this.genericProductService.create(createGenericProductDto);
  }

  @Get()
  findAll() {
    return this.genericProductService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.genericProductService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateGenericProductDto: UpdateGenericProductDto,
  ) {
    return this.genericProductService.update(+id, updateGenericProductDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.genericProductService.remove(+id);
  }
}
