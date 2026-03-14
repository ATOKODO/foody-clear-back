import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { CycleService } from './cycle.service';
import { Cycle, CycleColor, CycleDurationType } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';

describe('CycleService', () => {
  let service: CycleService;
  let cycleRepo: {
    create: jest.Mock;
    save: jest.Mock;
    find: jest.Mock;
    findOne: jest.Mock;
    delete: jest.Mock;
  };
  let daySetRepo: {
    findBy: jest.Mock;
  };

  beforeEach(async () => {
    cycleRepo = {
      create: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      delete: jest.fn(),
    };

    daySetRepo = {
      findBy: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CycleService,
        {
          provide: getRepositoryToken(Cycle),
          useValue: cycleRepo,
        },
        {
          provide: getRepositoryToken(DaySet),
          useValue: daySetRepo,
        },
      ],
    }).compile();

    service = module.get<CycleService>(CycleService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a cycle with a full daySetOrder timeline', async () => {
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
      durationCount: 7,
      durationType: CycleDurationType.JOUR,
      daySets: [orderedDaySets[1], orderedDaySets[0]],
    } as Cycle;

    daySetRepo.findBy.mockResolvedValue(orderedDaySets);
    cycleRepo.create.mockImplementation((payload) => payload);
    cycleRepo.save.mockResolvedValue(savedCycle);

    const result = await service.create(dto);

    expect(cycleRepo.create).toHaveBeenCalledWith({
      ...dto,
      durationCount: 7,
      durationType: CycleDurationType.JOUR,
      daySets: [orderedDaySets[1], orderedDaySets[0]],
    });
    expect(result.durationDays).toBe(7);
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
    ).rejects.toThrow(new BadRequestException('durationDays must be an integer >= 1'));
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
    ).rejects.toThrow(new BadRequestException('daySetOrder contains unknown day set ids'));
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
      new BadRequestException('daySetIds must match daySetOrder when both are provided'),
    );
  });

  it('rejects shrinking a cycle when day sets would remain beyond durationDays', async () => {
    cycleRepo.findOne.mockResolvedValue({
      id: 12,
      title: 'Cycle long',
      color: CycleColor.PURPLE,
      durationDays: 7,
      durationCount: 7,
      durationType: CycleDurationType.JOUR,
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
      new BadRequestException('daySetOrder cannot place day sets beyond durationDays'),
    );
  });

  it('returns durationDays and ordered daySetOrder on findAll with legacy fallback', async () => {
    cycleRepo.find.mockResolvedValue([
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
      },
    ] as unknown as Cycle[]);

    const [result] = await service.findAll();

    expect(result.durationDays).toBe(14);
    expect(result.daySetOrder).toEqual([9, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(result.daySets.map((daySet) => daySet.id)).toEqual([9, 3]);
  });
});
