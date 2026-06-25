import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DaySetService } from './day-set.service';
import { DaySet } from './entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';

describe('DaySetService', () => {
  let service: DaySetService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DaySetService,
        {
          provide: getRepositoryToken(DaySet),
          useValue: {
            create: jest.fn(),
            save: jest.fn(),
            find: jest.fn(),
            findOne: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Slot),
          useValue: {
            find: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Template),
          useValue: {
            findOne: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<DaySetService>(DaySetService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should allow DaySet slots to differ from the associated template slots', async () => {
    const daySet = {
      id: 1,
      title: 'Basique',
      slots: [{ id: 1 }, { id: 2 }, { id: 3 }],
      template: { id: 1 },
      templateId: 1,
    } as DaySet;
    const selectedSlots = [{ id: 1 }, { id: 3 }] as Slot[];
    const template = {
      id: 1,
      items: [{ slot: { id: 2 } }, { slot: { id: 2 } }],
    } as Template;

    jest.spyOn(service, 'findOne').mockResolvedValue(daySet);
    (service as any).slotRepo.find.mockResolvedValue(selectedSlots);
    (service as any).templateRepo.findOne.mockResolvedValue(template);
    (service as any).daySetRepo.save.mockImplementation(
      async (value: DaySet) => value,
    );

    const result = await service.update(1, {
      title: 'Basique',
      slotIds: [1, 3],
      templateId: 1,
    });

    expect(result.slots).toEqual(selectedSlots);
    expect(result.template).toBe(template);
    expect((service as any).daySetRepo.save).toHaveBeenCalledWith(daySet);
  });
});
