import { Test, TestingModule } from '@nestjs/testing';
import { CycleAssignmentController } from './cycle-assignment.controller';
import { CycleAssignmentService } from './cycle-assignment.service';

describe('CycleAssignmentController', () => {
  let controller: CycleAssignmentController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CycleAssignmentController],
      providers: [
        {
          provide: CycleAssignmentService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<CycleAssignmentController>(CycleAssignmentController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
