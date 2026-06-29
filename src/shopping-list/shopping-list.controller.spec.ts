import { Test, TestingModule } from '@nestjs/testing';
import { ShoppingListController } from './shopping-list.controller';
import { ShoppingListService } from './shopping-list.service';

describe('ShoppingListController', () => {
  let controller: ShoppingListController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ShoppingListController],
      providers: [
        {
          provide: ShoppingListService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
            createItem: jest.fn(),
            updateItem: jest.fn(),
            removeItem: jest.fn(),
            checkAll: jest.fn(),
            convertChecked: jest.fn(),
            saveTemplate: jest.fn(),
            findAllTemplates: jest.fn(),
            findOneTemplate: jest.fn(),
            createTemplate: jest.fn(),
            updateTemplate: jest.fn(),
            removeTemplate: jest.fn(),
            createFromTemplate: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<ShoppingListController>(ShoppingListController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
