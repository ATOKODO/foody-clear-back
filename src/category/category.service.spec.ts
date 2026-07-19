import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CategoryService } from './category.service';
import { Category } from './entities/category.entity';

const mockCategoryRepo = {
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  delete: jest.fn(),
};

describe('CategoryService', () => {
  let service: CategoryService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoryService,
        {
          provide: getRepositoryToken(Category),
          useValue: mockCategoryRepo,
        },
      ],
    }).compile();

    service = module.get<CategoryService>(CategoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('covers category CRUD success and not-found branches', async () => {
    const repo = (service as any).categoryRepo;
    const category = { id: 1, name: 'Fruit' };
    repo.create.mockReturnValue(category);
    repo.save.mockResolvedValue(category);
    repo.find.mockResolvedValue([category]);
    repo.findOne.mockResolvedValue(category);
    repo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.create({ name: 'Fruit' } as any)).resolves.toBe(
      category,
    );
    await expect(service.findAll()).resolves.toEqual([category]);
    await expect(service.findOne(1)).resolves.toBe(category);
    await expect(service.update(1, { name: 'Berries' } as any)).resolves.toBe(
      category,
    );
    expect(category.name).toBe('Berries');
    await expect(service.remove(1)).resolves.toBeUndefined();
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne(2)).rejects.toThrow();
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(2)).rejects.toThrow();
  });
});
