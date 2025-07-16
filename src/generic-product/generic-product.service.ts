import { Injectable } from '@nestjs/common';
import { CreateGenericProductDto } from './dto/create-generic-product.dto';
import { UpdateGenericProductDto } from './dto/update-generic-product.dto';

@Injectable()
export class GenericProductService {
  create(createGenericProductDto: CreateGenericProductDto) {
    return 'This action adds a new genericProduct';
  }

  findAll() {
    return `This action returns all genericProduct`;
  }

  findOne(id: number) {
    return `This action returns a #${id} genericProduct`;
  }

  update(id: number, updateGenericProductDto: UpdateGenericProductDto) {
    return `This action updates a #${id} genericProduct`;
  }

  remove(id: number) {
    return `This action removes a #${id} genericProduct`;
  }
}
