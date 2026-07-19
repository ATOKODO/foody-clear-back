import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SlotService } from './slot.service';
import { Slot } from './entities/slot.entity';

describe('SlotService', () => {
  let service: SlotService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SlotService,
        {
          provide: getRepositoryToken(Slot),
          useValue: {
            create: jest.fn(),
            save: jest.fn(),
            find: jest.fn(),
            findOne: jest.fn(),
            delete: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<SlotService>(SlotService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('covers slot CRUD success and not-found branches', async () => {
    const repo = (service as any).slotRepo;
    const slot = { id: 1, key: 'lunch', title: 'Lunch' };
    repo.create.mockReturnValue(slot);
    repo.save.mockResolvedValue(slot);
    repo.find.mockResolvedValue([slot]);
    repo.findOne.mockResolvedValue(slot);
    repo.delete.mockResolvedValue({ affected: 1 });
    await expect(
      service.create({ key: 'lunch', title: 'Lunch' } as any),
    ).resolves.toBe(slot);
    await expect(service.findAll()).resolves.toEqual([slot]);
    await expect(service.findOne(1)).resolves.toBe(slot);
    await expect(service.update(1, { title: 'Midday' } as any)).resolves.toBe(
      slot,
    );
    expect(slot.title).toBe('Midday');
    await expect(service.remove(1)).resolves.toBeUndefined();
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne(2)).rejects.toThrow();
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(2)).rejects.toThrow();
  });
});
