import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CycleAssignmentService } from './cycle-assignment.service';
import { CreateCycleAssignmentDto } from './dto/create-cycle-assignment.dto';
import { UpdateCycleAssignmentDto } from './dto/update-cycle-assignment.dto';

@Controller(['cycle-assignment', 'cycle-assignments', 'cycle_assignment'])
export class CycleAssignmentController {
  constructor(
    private readonly cycleAssignmentService: CycleAssignmentService,
  ) {}

  @Post()
  create(@Body() createCycleAssignmentDto: CreateCycleAssignmentDto) {
    return this.cycleAssignmentService.create(createCycleAssignmentDto);
  }

  @Get()
  findAll(@Query('from') from?: string, @Query('to') to?: string) {
    if (!from && !to) {
      return this.cycleAssignmentService.findAll();
    }

    if (!from || !to) {
      throw new BadRequestException(
        'from and to query params must be provided together',
      );
    }

    return this.cycleAssignmentService.getAssignmentsInRange(from, to);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.cycleAssignmentService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateCycleAssignmentDto: UpdateCycleAssignmentDto,
  ) {
    return this.cycleAssignmentService.update(+id, updateCycleAssignmentDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.cycleAssignmentService.remove(+id);
  }
}
