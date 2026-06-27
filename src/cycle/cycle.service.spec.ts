import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CycleService } from './cycle.service';
import { Cycle, CycleColor, CycleDurationType } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import {
  CycleAssignmentGapMode,
  CycleAssignmentRescheduleScope,
} from './dto/update-cycle.dto';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Template } from 'src/template/entities/template.entity';

describe('CycleService', () => {
  let service: CycleService;
  let cycleRepo: {
    create: jest.Mock;
    save: jest.Mock;
    find: jest.Mock;
    findOne: jest.Mock;
    delete: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let daySetRepo: {
    findBy: jest.Mock;
  };
  let slotRepo: {
    findBy: jest.Mock;
  };
  let templateRepo: {
    findOne: jest.Mock;
  };
  let dataSource: {
    transaction: jest.Mock;
  };
  let transactionCycleRepo: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let transactionAssignmentRepo: {
    createQueryBuilder: jest.Mock;
    save: jest.Mock;
  };
  let transactionManager: {
    getRepository: jest.Mock;
  };

  beforeEach(async () => {
    cycleRepo = {
      create: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    daySetRepo = {
      findBy: jest.fn(),
    };
    slotRepo = {
      findBy: jest.fn(),
    };
    templateRepo = {
      findOne: jest.fn(),
    };

    transactionCycleRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    transactionAssignmentRepo = {
      createQueryBuilder: jest.fn(),
      save: jest.fn(),
    };

    transactionManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Cycle) {
          return transactionCycleRepo;
        }

        if (entity === CycleAssignment) {
          return transactionAssignmentRepo;
        }

        throw new Error('Unexpected repository request');
      }),
    };

    dataSource = {
      transaction: jest.fn(
        (callback: (manager: typeof transactionManager) => unknown) =>
          callback(transactionManager),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CycleService,
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: getRepositoryToken(Cycle),
          useValue: cycleRepo,
        },
        {
          provide: getRepositoryToken(DaySet),
          useValue: daySetRepo,
        },
        {
          provide: getRepositoryToken(Slot),
          useValue: slotRepo,
        },
        {
          provide: getRepositoryToken(Template),
          useValue: templateRepo,
        },
      ],
    }).compile();

    service = module.get<CycleService>(CycleService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a cycle with selected default slots', async () => {
    const slots = [
      { id: 11, key: 'breakfast', title: 'Petit dejeuner', sortOrder: 1 },
      { id: 12, key: 'lunch', title: 'Dejeuner', sortOrder: 2 },
    ] as Slot[];
    slotRepo.findBy.mockResolvedValue(slots);
    cycleRepo.create.mockImplementation((value) => value);
    cycleRepo.save.mockImplementation((value) =>
      Promise.resolve({ id: 1, ...value }),
    );

    const result = await service.create({
      title: 'Cycle slots',
      color: CycleColor.BLUE,
      durationDays: 7,
      slotIds: [11, 12],
    });

    expect(slotRepo.findBy).toHaveBeenCalled();
    expect(cycleRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ slots }),
    );
    expect(result.slots).toEqual(slots);
  });

  it('rejects unknown default cycle slots', async () => {
    slotRepo.findBy.mockResolvedValue([
      { id: 11, key: 'breakfast', title: 'Petit dejeuner', sortOrder: 1 },
    ]);

    await expect(
      service.create({
        title: 'Cycle slots',
        color: CycleColor.BLUE,
        durationDays: 7,
        slotIds: [11, 99],
      }),
    ).rejects.toThrow(
      new BadRequestException('slotIds contains unknown slot ids'),
    );
  });

  it('creates a cycle with a full daySetOrder timeline and canonical duration fields', async () => {
    const dto = {
      title: 'Cycle 7 jours',
      color: CycleColor.BLUE,
      durationDays: 7,
      daySetOrder: [0, 3, 0, 1, 0, 0, 0],
    };
    const orderedDaySets = [
      { id: 1, title: 'Jour 1' },
      { id: 3, title: 'Jour 3' },
    ] as DaySet[];
    const savedCycle = {
      id: 5,
      ...dto,
      durationCount: 1,
      durationType: CycleDurationType.SEMAINE,
      daySets: [orderedDaySets[1], orderedDaySets[0]],
      slots: [],
      defaultTemplateId: null,
      defaultTemplate: null,
      nutritionValues: [],
      assignments: [],
    } as Cycle;

    daySetRepo.findBy.mockResolvedValue(orderedDaySets);
    cycleRepo.create.mockImplementation((payload) => payload);
    cycleRepo.save.mockResolvedValue(savedCycle);

    const result = await service.create(dto);

    expect(cycleRepo.create).toHaveBeenCalledWith({
      ...dto,
      durationCount: 1,
      durationType: CycleDurationType.SEMAINE,
      daySets: [orderedDaySets[1], orderedDaySets[0]],
      slots: [],
      defaultTemplate: null,
      defaultTemplateId: null,
    });
    expect(result.durationDays).toBe(7);
    expect(result.durationCount).toBe(1);
    expect(result.durationType).toBe(CycleDurationType.SEMAINE);
    expect(result.daySetOrder).toEqual([0, 3, 0, 1, 0, 0, 0]);
    expect(result.daySets.map((daySet) => daySet.id)).toEqual([3, 1]);
  });

  it('rejects durationDays below 1', async () => {
    await expect(
      service.create({
        title: 'Cycle invalide',
        color: CycleColor.RED,
        durationDays: 0,
      } as Partial<Cycle> as never),
    ).rejects.toThrow(
      new BadRequestException('durationDays must be an integer >= 1'),
    );
  });

  it('rejects duplicate day set ids', async () => {
    await expect(
      service.create({
        title: 'Cycle invalide',
        color: CycleColor.RED,
        durationDays: 4,
        daySetOrder: [0, 1, 0, 1],
      } as Partial<Cycle> as never),
    ).rejects.toThrow(
      new BadRequestException('daySetOrder contains duplicate day set ids'),
    );
  });

  it('rejects unknown day set ids', async () => {
    daySetRepo.findBy.mockResolvedValue([{ id: 1 }] as DaySet[]);

    await expect(
      service.create({
        title: 'Cycle invalide',
        color: CycleColor.RED,
        durationDays: 4,
        daySetOrder: [0, 1, 0, 2],
      } as Partial<Cycle> as never),
    ).rejects.toThrow(
      new BadRequestException('daySetOrder contains unknown day set ids'),
    );
  });

  it('rejects daySetOrder longer than durationDays', async () => {
    await expect(
      service.create({
        title: 'Cycle invalide',
        color: CycleColor.RED,
        durationDays: 1,
        daySetOrder: [1, 2],
      } as Partial<Cycle> as never),
    ).rejects.toThrow(
      new BadRequestException('daySetOrder length cannot exceed durationDays'),
    );
  });

  it('accepts legacy daySetIds when daySetOrder is omitted', async () => {
    const orderedDaySets = [
      { id: 2, title: 'Jour 2' },
      { id: 4, title: 'Jour 4' },
    ] as DaySet[];
    daySetRepo.findBy.mockResolvedValue(orderedDaySets);
    cycleRepo.create.mockImplementation((payload) => payload);
    cycleRepo.save.mockResolvedValue({
      id: 8,
      title: 'Compat legacy',
      color: CycleColor.GREEN,
      durationDays: 5,
      durationCount: 5,
      durationType: CycleDurationType.JOUR,
      daySetOrder: [2, 4, 0, 0, 0],
      daySets: orderedDaySets,
    } as Cycle);

    const result = await service.create({
      title: 'Compat legacy',
      color: CycleColor.GREEN,
      durationDays: 5,
      daySetIds: [2, 4],
    });

    expect(cycleRepo.create).toHaveBeenCalledWith({
      title: 'Compat legacy',
      color: CycleColor.GREEN,
      durationDays: 5,
      durationCount: 5,
      durationType: CycleDurationType.JOUR,
      daySets: orderedDaySets,
      daySetOrder: [2, 4, 0, 0, 0],
      slots: [],
      defaultTemplate: null,
      defaultTemplateId: null,
    });
    expect(result.daySetOrder).toEqual([2, 4, 0, 0, 0]);
  });

  it('rejects mismatched daySetIds and daySetOrder when both are provided', async () => {
    await expect(
      service.create({
        title: 'Cycle invalide',
        color: CycleColor.ORANGE,
        durationDays: 5,
        daySetIds: [1, 2],
        daySetOrder: [0, 2, 0, 1, 0],
      }),
    ).rejects.toThrow(
      new BadRequestException(
        'daySetIds must match daySetOrder when both are provided',
      ),
    );
  });

  it('rejects shrinking a cycle when day sets would remain beyond durationDays', async () => {
    transactionCycleRepo.findOne.mockResolvedValue({
      id: 12,
      title: 'Cycle long',
      color: CycleColor.PURPLE,
      durationDays: 7,
      durationCount: 1,
      durationType: CycleDurationType.SEMAINE,
      daySetOrder: [0, 0, 0, 0, 0, 0, 4],
      daySets: [{ id: 4, title: 'Jour 4' }],
      nutritionValues: [],
      assignments: [],
    } as unknown as Cycle);

    await expect(
      service.update(12, {
        durationDays: 5,
      }),
    ).rejects.toThrow(
      new BadRequestException(
        'daySetOrder cannot place day sets beyond durationDays',
      ),
    );
  });

  it('reschedules future assignments in preserve mode when a cycle gets longer', async () => {
    const existingCycle = {
      id: 21,
      title: 'Cycle A',
      color: CycleColor.BLUE,
      durationDays: 7,
      durationCount: 1,
      durationType: CycleDurationType.SEMAINE,
      daySetOrder: [0, 0, 0, 0, 0, 0, 0],
      daySets: [],
      slots: [],
      defaultTemplateId: null,
      defaultTemplate: null,
      nutritionValues: [],
      assignments: [],
    } as Cycle;
    const savedCycle = {
      ...existingCycle,
      durationDays: 10,
      durationCount: 10,
      durationType: CycleDurationType.JOUR,
    } as Cycle;
    const sameCycleAssignments = [
      createAssignment({
        id: 1,
        cycle: existingCycle,
        startDateLocal: '2026-03-01',
        endDateLocal: '2026-03-07',
      }),
      createAssignment({
        id: 2,
        cycle: existingCycle,
        startDateLocal: '2026-03-10',
        endDateLocal: '2026-03-16',
      }),
    ];
    const futureAssignments = [
      createAssignment({
        id: 2,
        cycle: savedCycle,
        startDateLocal: '2026-03-10',
        endDateLocal: '2026-03-16',
      }),
      createAssignment({
        id: 3,
        cycle: createCycle({ id: 31, durationDays: 4 }),
        startDateLocal: '2026-03-17',
        endDateLocal: '2026-03-20',
      }),
      createAssignment({
        id: 4,
        cycle: createCycle({ id: 32, durationDays: 7 }),
        startDateLocal: '2026-03-21',
        endDateLocal: '2026-03-27',
      }),
    ];

    transactionCycleRepo.findOne.mockResolvedValue(existingCycle);
    transactionCycleRepo.save.mockResolvedValue(savedCycle);
    transactionAssignmentRepo.createQueryBuilder
      .mockReturnValueOnce(createAssignmentQueryBuilder(sameCycleAssignments))
      .mockReturnValueOnce(createAssignmentQueryBuilder(futureAssignments));

    await service.update(21, {
      durationDays: 10,
      assignmentRescheduleScope: CycleAssignmentRescheduleScope.FUTURE,
      assignmentGapMode: CycleAssignmentGapMode.PRESERVE,
      assignmentEffectiveDateLocal: '2026-03-14',
    });

    expect(transactionAssignmentRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 2,
        startDateLocal: '2026-03-10',
        endDateLocal: '2026-03-19',
      }),
      expect.objectContaining({
        id: 3,
        startDateLocal: '2026-03-20',
        endDateLocal: '2026-03-23',
      }),
      expect.objectContaining({
        id: 4,
        startDateLocal: '2026-03-24',
        endDateLocal: '2026-03-30',
      }),
    ]);
  });

  it('compacts the rest of the timeline when a cycle gets shorter in all mode', async () => {
    const existingCycle = createCycle({
      id: 51,
      durationDays: 10,
      durationCount: 10,
      durationType: CycleDurationType.JOUR,
    });
    const savedCycle = createCycle({
      id: 51,
      durationDays: 7,
      durationCount: 1,
      durationType: CycleDurationType.SEMAINE,
    });
    const sameCycleAssignments = [
      createAssignment({
        id: 11,
        cycle: existingCycle,
        startDateLocal: '2026-03-01',
        endDateLocal: '2026-03-10',
      }),
    ];
    const futureAssignments = [
      createAssignment({
        id: 11,
        cycle: savedCycle,
        startDateLocal: '2026-03-01',
        endDateLocal: '2026-03-10',
      }),
      createAssignment({
        id: 12,
        cycle: createCycle({ id: 61, durationDays: 3 }),
        startDateLocal: '2026-03-15',
        endDateLocal: '2026-03-17',
      }),
      createAssignment({
        id: 13,
        cycle: createCycle({ id: 62, durationDays: 5 }),
        startDateLocal: '2026-03-25',
        endDateLocal: '2026-03-29',
      }),
    ];

    transactionCycleRepo.findOne.mockResolvedValue(existingCycle);
    transactionCycleRepo.save.mockResolvedValue(savedCycle);
    transactionAssignmentRepo.createQueryBuilder
      .mockReturnValueOnce(createAssignmentQueryBuilder(sameCycleAssignments))
      .mockReturnValueOnce(createAssignmentQueryBuilder(futureAssignments));

    await service.update(51, {
      durationDays: 7,
      assignmentRescheduleScope: CycleAssignmentRescheduleScope.ALL,
      assignmentGapMode: CycleAssignmentGapMode.COMPACT,
    });

    expect(transactionAssignmentRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 11,
        startDateLocal: '2026-03-01',
        endDateLocal: '2026-03-07',
      }),
      expect.objectContaining({
        id: 12,
        startDateLocal: '2026-03-08',
        endDateLocal: '2026-03-10',
      }),
      expect.objectContaining({
        id: 13,
        startDateLocal: '2026-03-11',
        endDateLocal: '2026-03-15',
      }),
    ]);
  });

  it('returns durationDays and ordered daySetOrder on findAll with legacy fallback', async () => {
    const queryBuilder = createCycleListQueryBuilder([
      {
        id: 11,
        title: 'Cycle legacy',
        color: CycleColor.YELLOW,
        durationDays: null,
        durationCount: 2,
        durationType: CycleDurationType.SEMAINE,
        daySetOrder: [],
        nutritionValues: [],
        daySets: [
          { id: 9, title: 'Jour 9' },
          { id: 3, title: 'Jour 3' },
        ],
        assignments: [],
      } as unknown as Cycle,
    ]);
    cycleRepo.createQueryBuilder.mockReturnValue(queryBuilder);

    const [result] = await service.findAll();

    expect(result.durationDays).toBe(14);
    expect(result.durationCount).toBe(2);
    expect(result.durationType).toBe(CycleDurationType.SEMAINE);
    expect(result.daySetOrder).toEqual([
      9, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(result.daySets.map((daySet) => daySet.id)).toEqual([9, 3]);
  });

  function createCycleListQueryBuilder(cycles: Cycle[]) {
    return {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(cycles),
    };
  }

  function createAssignmentQueryBuilder(assignments: CycleAssignment[]) {
    return {
      innerJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(assignments),
    };
  }

  function createCycle(overrides: Partial<Cycle> = {}): Cycle {
    return {
      id: overrides.id ?? 1,
      title: overrides.title ?? 'Cycle',
      color: overrides.color ?? CycleColor.BLUE,
      durationDays: overrides.durationDays ?? 7,
      durationCount: overrides.durationCount ?? 1,
      durationType: overrides.durationType ?? CycleDurationType.SEMAINE,
      daySetOrder: overrides.daySetOrder ?? [0, 0, 0, 0, 0, 0, 0],
      daySets: overrides.daySets ?? [],
      nutritionValues: overrides.nutritionValues ?? [],
      assignments: overrides.assignments ?? [],
    } as Cycle;
  }

  function createAssignment(
    overrides: Partial<CycleAssignment> & { cycle: Cycle },
  ): CycleAssignment {
    return {
      id: overrides.id ?? 1,
      cycle: overrides.cycle,
      startDateLocal: overrides.startDateLocal ?? '2026-03-01',
      endDateLocal: overrides.endDateLocal ?? '2026-03-07',
    } as CycleAssignment;
  }
});
