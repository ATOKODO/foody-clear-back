import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { CycleAssignmentController } from './cycle-assignment.controller';
import { CycleAssignmentService } from './cycle-assignment.service';

describe('CycleAssignmentController', () => {
  let controller: CycleAssignmentController;
  let cycleAssignmentService: {
    create: jest.Mock;
    findAll: jest.Mock;
    getAssignmentsInRange: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
  };

  beforeEach(async () => {
    cycleAssignmentService = {
      create: jest.fn(),
      findAll: jest.fn(),
      getAssignmentsInRange: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CycleAssignmentController],
      providers: [
        {
          provide: CycleAssignmentService,
          useValue: cycleAssignmentService,
        },
      ],
    }).compile();

    controller = module.get<CycleAssignmentController>(
      CycleAssignmentController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('calls findAll when no query range is provided', async () => {
    await controller.findAll();
    expect(cycleAssignmentService.findAll).toHaveBeenCalled();
    expect(cycleAssignmentService.getAssignmentsInRange).not.toHaveBeenCalled();
  });

  it('calls getAssignmentsInRange when both from and to are provided', async () => {
    await controller.findAll('2026-02-01', '2026-02-10');
    expect(cycleAssignmentService.getAssignmentsInRange).toHaveBeenCalledWith(
      '2026-02-01',
      '2026-02-10',
    );
    expect(cycleAssignmentService.findAll).not.toHaveBeenCalled();
  });

  it('throws when only one of from/to is provided', () => {
    expect(() => controller.findAll('2026-02-01')).toThrow(BadRequestException);
    expect(() => controller.findAll(undefined, '2026-02-10')).toThrow(
      BadRequestException,
    );
  });
});
