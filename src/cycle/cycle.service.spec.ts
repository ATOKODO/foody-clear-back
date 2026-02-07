import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CycleService } from './cycle.service';
import { Cycle } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';

describe('CycleService', () => {
  let service: CycleService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CycleService,
        {
          provide: getRepositoryToken(Cycle),
          useValue: {
            create: jest.fn(),
            save: jest.fn(),
            find: jest.fn(),
            findOne: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(DaySet),
          useValue: {
            findBy: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<CycleService>(CycleService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
