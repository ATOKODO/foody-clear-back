import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TagService } from './tag.service';
import { Tag } from './entities/tag.entity';

const mockTagRepo = {
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  delete: jest.fn(),
};

describe('TagService', () => {
  let service: TagService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TagService,
        {
          provide: getRepositoryToken(Tag),
          useValue: mockTagRepo,
        },
      ],
    }).compile();

    service = module.get<TagService>(TagService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('covers tag CRUD success and not-found branches', async () => {
    const repo = (service as any).tagRepo;
    const tag = { id: 1, name: 'Vegetarian' };
    repo.create.mockReturnValue(tag);
    repo.save.mockResolvedValue(tag);
    repo.find.mockResolvedValue([tag]);
    repo.findOne.mockResolvedValue(tag);
    repo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.create({ name: 'Vegetarian' } as any)).resolves.toBe(
      tag,
    );
    await expect(service.findAll()).resolves.toEqual([tag]);
    await expect(service.findOne(1)).resolves.toBe(tag);
    await expect(service.update(1, { name: 'Vegan' } as any)).resolves.toBe(
      tag,
    );
    expect(tag.name).toBe('Vegan');
    await expect(service.remove(1)).resolves.toBeUndefined();
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne(2)).rejects.toThrow();
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(2)).rejects.toThrow();
  });
});
