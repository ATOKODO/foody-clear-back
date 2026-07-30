import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateSlotDto } from './dto/create-slot.dto';
import { UpdateSlotDto } from './dto/update-slot.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Slot } from './entities/slot.entity';

@Injectable()
export class SlotService {
  /** Creates a slot service backed by the slot repository. */
  constructor(
    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,
  ) {}

  /** Persists and returns a new meal slot. */
  async create(createSlotDto: CreateSlotDto): Promise<Slot> {
    const slot = this.slotRepo.create(createSlotDto);
    return this.slotRepo.save(slot);
  }

  /** Returns all slots in their stable display order. */
  findAll(): Promise<Slot[]> {
    return this.slotRepo.find({ order: { sortOrder: 'ASC', id: 'ASC' } });
  }

  /** Returns one slot or raises a not-found error for an unknown id. */
  async findOne(id: number): Promise<Slot> {
    const slot = await this.slotRepo.findOne({ where: { id } });
    if (!slot) {
      throw new NotFoundException(`Slot with id ${id} not found`);
    }
    return slot;
  }

  /** Applies a partial update to an existing slot and persists it. */
  async update(id: number, updateSlotDto: UpdateSlotDto): Promise<Slot> {
    const slot = await this.findOne(id);
    Object.assign(slot, updateSlotDto);
    return this.slotRepo.save(slot);
  }

  /** Deletes a slot or raises a not-found error when it does not exist. */
  async remove(id: number): Promise<void> {
    const result = await this.slotRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Slot with id ${id} not found`);
    }
  }
}
