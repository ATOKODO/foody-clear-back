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

  it('covers day-set creation, reads, updates, and failure branches', async () => {
    const daySetRepo = (service as any).daySetRepo;
    const slotRepo = (service as any).slotRepo;
    const templateRepo = (service as any).templateRepo;
    const slots = [
      { id: 1, sortOrder: 1 },
      { id: 2, sortOrder: 2 },
    ];
    const template = { id: 4, items: [] };
    const daySet = {
      id: 2,
      title: 'Training',
      slots: [],
      template: null,
      templateId: null,
    };
    slotRepo.find
      .mockResolvedValueOnce(slots)
      .mockResolvedValueOnce([slots[0]]);
    templateRepo.findOne.mockResolvedValue(template);
    daySetRepo.create.mockReturnValue(daySet);
    daySetRepo.save.mockResolvedValue(daySet);
    daySetRepo.find.mockResolvedValue([daySet]);
    daySetRepo.findOne.mockResolvedValue(daySet);
    daySetRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(
      service.create({
        title: 'Training',
        slotIds: [1, 2],
        templateId: 4,
      } as any),
    ).resolves.toBe(daySet);
    await expect(service.findAll()).resolves.toEqual([daySet]);
    await expect(service.findOne(2)).resolves.toBe(daySet);
    await expect(
      service.update(2, {
        title: 'Updated',
        slotIds: [1],
        templateId: null,
      } as any),
    ).resolves.toBe(daySet);
    expect(daySet.templateId).toBeNull();
    await expect(service.remove(2)).resolves.toBeUndefined();
    daySetRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne(99)).rejects.toThrow();
    daySetRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(99)).rejects.toThrow();
    slotRepo.find.mockResolvedValue([{ id: 1 }]);
    await expect(
      service.create({ title: 'Missing', slotIds: [1, 2] } as any),
    ).rejects.toThrow();
    templateRepo.findOne.mockResolvedValue(null);
    await expect(
      service.create({ title: 'Missing', templateId: 99 } as any),
    ).rejects.toThrow();
  });
});
