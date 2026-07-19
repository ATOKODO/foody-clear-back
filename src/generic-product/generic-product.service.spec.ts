import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GenericProductService } from './generic-product.service';
import { GenericProduct } from './entities/generic-product.entity';

const mockGenericProductRepo = {
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  delete: jest.fn(),
};

describe('GenericProductService', () => {
  let service: GenericProductService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GenericProductService,
        {
          provide: getRepositoryToken(GenericProduct),
          useValue: mockGenericProductRepo,
        },
      ],
    }).compile();

    service = module.get<GenericProductService>(GenericProductService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('covers generic product CRUD success and not-found branches', async () => {
    const repo = (service as any).genericProductRepo;
    const generic = { id: 1, name: 'Basic' };
    repo.create.mockReturnValue(generic);
    repo.save.mockResolvedValue(generic);
    repo.find.mockResolvedValue([generic]);
    repo.findOne.mockResolvedValue(generic);
    repo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.create({ name: 'Basic' } as any)).resolves.toBe(
      generic,
    );
    await expect(service.findAll()).resolves.toEqual([generic]);
    await expect(service.findOne(1)).resolves.toBe(generic);
    await expect(service.update(1, { name: 'Updated' } as any)).resolves.toBe(
      generic,
    );
    expect(generic.name).toBe('Updated');
    await expect(service.remove(1)).resolves.toBeUndefined();
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne(2)).rejects.toThrow();
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(2)).rejects.toThrow();
  });
});
