import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { CycleAssignmentService } from './cycle-assignment.service';
import { CycleAssignment } from './entities/cycle-assignment.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';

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

  beforeEach(async () => {
    assignmentRepo = {
      create: jest.fn(),
      createQueryBuilder: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      delete: jest.fn(),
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
          useValue: {
            findOne: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<CycleAssignmentService>(CycleAssignmentService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns assignments intersecting an inclusive date range', async () => {
    const expected = [{ id: 1 }] as CycleAssignment[];
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(expected),
    };
    assignmentRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getAssignmentsInRange('2026-02-01', '2026-02-10');

    expect(assignmentRepo.createQueryBuilder).toHaveBeenCalledWith('assignment');
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('assignment.cycle', 'cycle');
    expect(qb.where).toHaveBeenCalledWith('assignment.startDateLocal <= :toDateLocal', {
      toDateLocal: '2026-02-10',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('assignment.endDateLocal >= :fromDateLocal', {
      fromDateLocal: '2026-02-01',
    });
    expect(qb.orderBy).toHaveBeenCalledWith('assignment.startDateLocal', 'ASC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('assignment.id', 'ASC');
    expect(result).toBe(expected);
  });

  it('throws when the range is invalid', async () => {
    await expect(service.getAssignmentsInRange('2026-02-10', '2026-02-01')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
