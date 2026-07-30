import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { CycleAssignmentService } from './cycle-assignment.service';
import { CycleAssignment } from './entities/cycle-assignment.entity';
import {
  Cycle,
  CycleColor,
  CycleDurationType,
} from 'src/cycle/entities/cycle.entity';

describe('CycleAssignmentService', () => {
  let service: CycleAssignmentService;
  let assignmentRepo: {
    create: jest.Mock;
    createQueryBuilder: jest.Mock;
    save: jest.Mock;
    find: jest.Mock;
    findOne: jest.Mock;
    delete: jest.Mock;
  };
  let cycleRepo: {
    findOne: jest.Mock;
  };

  beforeEach(async () => {
    assignmentRepo = {
      create: jest.fn(),
      createQueryBuilder: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      delete: jest.fn(),
    };
    cycleRepo = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CycleAssignmentService,
        {
          provide: getRepositoryToken(CycleAssignment),
          useValue: assignmentRepo,
        },
        {
          provide: getRepositoryToken(Cycle),
          useValue: cycleRepo,
        },
      ],
    }).compile();

    service = module.get<CycleAssignmentService>(CycleAssignmentService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns assignments intersecting an inclusive date range', async () => {
    const expected = [
      {
        id: 1,
        cycle: {
          id: 11,
          title: 'Cycle planning',
          color: CycleColor.BLUE,
          durationDays: 14,
          durationCount: 99,
          durationType: CycleDurationType.JOUR,
        },
      },
    ] as CycleAssignment[];
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(expected),
    };
    assignmentRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getAssignmentsInRange(
      '2026-02-01',
      '2026-02-10',
    );

    expect(assignmentRepo.createQueryBuilder).toHaveBeenCalledWith(
      'assignment',
    );
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith(
      'assignment.cycle',
      'cycle',
    );
    expect(qb.where).toHaveBeenCalledWith(
      'assignment.startDateLocal <= :toDateLocal',
      {
        toDateLocal: '2026-02-10',
      },
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      'assignment.endDateLocal >= :fromDateLocal',
      {
        fromDateLocal: '2026-02-01',
      },
    );
    expect(qb.orderBy).toHaveBeenCalledWith('assignment.startDateLocal', 'ASC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('assignment.id', 'ASC');
    expect(result).toEqual([
      expect.objectContaining({
        id: 1,
        cycle: expect.objectContaining({
          durationDays: 14,
          durationCount: 2,
          durationType: CycleDurationType.SEMAINE,
        }),
      }),
    ]);
  });

  it('throws when the range is invalid', async () => {
    await expect(
      service.getAssignmentsInRange('2026-02-10', '2026-02-01'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('computes endDateLocal from durationDays on create', async () => {
    const cycle = {
      id: 11,
      title: 'Cycle long',
      color: CycleColor.BLUE,
      durationDays: 30,
      durationCount: 4,
      durationType: CycleDurationType.SEMAINE,
    } as Cycle;
    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const createdAssignment = {
      cycle,
      startDateLocal: '2026-03-10',
      endDateLocal: '2026-04-08',
    } as CycleAssignment;

    cycleRepo.findOne.mockResolvedValue(cycle);
    assignmentRepo.createQueryBuilder.mockReturnValue(qb);
    assignmentRepo.create.mockReturnValue(createdAssignment);
    assignmentRepo.save.mockResolvedValue({ ...createdAssignment, id: 1 });

    const result = await service.create({
      cycleId: 11,
      startDateLocal: '2026-03-10',
      endDateLocal: '2026-03-11',
    });

    expect(assignmentRepo.create).toHaveBeenCalledWith({
      cycle,
      startDateLocal: '2026-03-10',
      endDateLocal: '2026-04-08',
    });
    expect(result.endDateLocal).toBe('2026-04-08');
    expect(result.cycle.durationCount).toBe(1);
    expect(result.cycle.durationType).toBe(CycleDurationType.MOIS);
  });

  it('uses legacy duration fallback when durationDays is missing', async () => {
    const cycle = {
      id: 12,
      title: 'Cycle legacy',
      color: CycleColor.GREEN,
      durationDays: null,
      durationCount: 2,
      durationType: CycleDurationType.SEMAINE,
    } as Cycle;
    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };

    cycleRepo.findOne.mockResolvedValue(cycle);
    assignmentRepo.createQueryBuilder.mockReturnValue(qb);
    assignmentRepo.create.mockImplementation((payload) => payload);
    assignmentRepo.save.mockImplementation(async (payload) => ({
      id: 2,
      ...payload,
    }));

    const result = await service.create({
      cycleId: 12,
      startDateLocal: '2026-03-10',
    });

    expect(result.endDateLocal).toBe('2026-03-23');
  });
});
