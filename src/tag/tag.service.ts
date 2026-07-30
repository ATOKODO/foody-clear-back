import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateTagDto } from './dto/create-tag.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tag } from './entities/tag.entity';

@Injectable()
export class TagService {
  /** Creates a tag service backed by the tag repository. */
  constructor(
    @InjectRepository(Tag)
    private readonly tagRepo: Repository<Tag>,
  ) {}

  /** Persists and returns a new tag. */
  async create(dto: CreateTagDto): Promise<Tag> {
    const tag = this.tagRepo.create(dto);
    return this.tagRepo.save(tag);
  }

  /** Returns every tag in repository order. */
  findAll(): Promise<Tag[]> {
    return this.tagRepo.find();
  }

  /** Returns one tag or raises a not-found error for an unknown id. */
  async findOne(id: number): Promise<Tag> {
    const tag = await this.tagRepo.findOne({ where: { id } });
    if (!tag) {
      throw new NotFoundException(`Tag with id ${id} not found`);
    }
    return tag;
  }

  /** Applies a partial update to an existing tag and persists it. */
  async update(id: number, dto: UpdateTagDto): Promise<Tag> {
    const tag = await this.findOne(id);
    Object.assign(tag, dto);
    return this.tagRepo.save(tag);
  }

  /** Deletes a tag or raises a not-found error when it does not exist. */
  async remove(id: number): Promise<void> {
    const result = await this.tagRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Tag with id ${id} not found`);
    }
  }
}
