import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, ConflictException } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { Transaction } from './entities/transaction.entity';
import { User } from '../users/entities/user.entity';
import { Product } from '../products/entities/product.entity';
import { ProductStatus } from 'src/constants';
import { CreateTransactionDto } from './dto/create-transaction.dto';

type MockRepo = {
  findOne: jest.Mock;
  create: jest.Mock;
  save: jest.Mock;
  find: jest.Mock;
};

const createMockRepo = (): MockRepo => ({
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
});

describe('TransactionsService', () => {
  let service: TransactionsService;
  let transactionRepo: MockRepo;
  let userRepo: MockRepo;
  let productRepo: MockRepo;

  const mockUser = {
    id: 1,
    name: 'ym',
    email: 'ym@gmail.com',
  } as User;

  const mockProduct = {
    id: 2,
    name: 'test-widget',
    price: 10,
    quantity: 100,
    status: ProductStatus.FOR_SALE,
  } as Product;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        {
          provide: getRepositoryToken(Transaction),
          useValue: createMockRepo(),
        },
        {
          provide: getRepositoryToken(User),
          useValue: createMockRepo(),
        },
        {
          provide: getRepositoryToken(Product),
          useValue: createMockRepo(),
        },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
    transactionRepo = module.get(getRepositoryToken(Transaction));
    userRepo = module.get(getRepositoryToken(User));
    productRepo = module.get(getRepositoryToken(Product));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('should create a transaction successfully when user and product exist and stock is sufficient', async () => {
      const dto = { userId: 1, productId: 2, quantity: 30 };
      const productForThisTest = { ...mockProduct, quantity: 100 };

      userRepo.findOne.mockResolvedValue(mockUser);
      productRepo.findOne.mockResolvedValue(productForThisTest);
      transactionRepo.create.mockReturnValue({ ...dto, id: 1 });
      transactionRepo.save.mockResolvedValue({
        id: 1,
        user: mockUser,
        product: productForThisTest,
        quantity: 30,
      });
      productRepo.save.mockResolvedValue(productForThisTest);

      const result = await service.create(dto as CreateTransactionDto);

      expect(result.statusCode).toBe(201);
      expect(result.data?.quantity).toBe(30);
      expect(transactionRepo.save).toHaveBeenCalled();
    });

    it('BUG-002: should DECREASE product stock by the transaction quantity, not increase it', async () => {
      const dto = { userId: 1, productId: 2, quantity: 30 };
      // fresh object per test to avoid cross-test mutation leaking
      const productForThisTest = { ...mockProduct, quantity: 100 };

      userRepo.findOne.mockResolvedValue(mockUser);
      productRepo.findOne.mockResolvedValue(productForThisTest);
      transactionRepo.create.mockReturnValue({ ...dto, id: 1 });
      transactionRepo.save.mockResolvedValue({
        id: 1,
        user: mockUser,
        product: productForThisTest,
        quantity: 30,
      });
      productRepo.save.mockImplementation((p) => Promise.resolve(p));

      await service.create(dto as CreateTransactionDto);

      // Expected (correct) behavior: 100 - 30 = 70
      // Current buggy behavior will actually leave productForThisTest.quantity at 130
      expect(productForThisTest.quantity).toBe(70);
    });

    it('should throw NotFoundException when userId does not exist', async () => {
      const dto = { userId: 999, productId: 2, quantity: 5 };
      userRepo.findOne.mockResolvedValue(null);

      await expect(service.create(dto as CreateTransactionDto)).rejects.toThrow(
        NotFoundException,
      );
      expect(productRepo.findOne).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when productId does not exist', async () => {
      const dto = { userId: 1, productId: 999, quantity: 5 };
      userRepo.findOne.mockResolvedValue(mockUser);
      productRepo.findOne.mockResolvedValue(null);

      await expect(service.create(dto as CreateTransactionDto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ConflictException when quantity exceeds available stock', async () => {
      const dto = { userId: 1, productId: 2, quantity: 9999 };
      const productForThisTest = { ...mockProduct, quantity: 100 };

      userRepo.findOne.mockResolvedValue(mockUser);
      productRepo.findOne.mockResolvedValue(productForThisTest);

      await expect(service.create(dto as CreateTransactionDto)).rejects.toThrow(
        ConflictException,
      );
      expect(transactionRepo.save).not.toHaveBeenCalled();
    });

    it('should mark product OUT_OF_STOCK when stock reaches exactly zero after purchase', async () => {
      // NOTE: written against the CORRECT (post-fix) behavior — buying all
      // remaining stock should deplete it to zero and flip the status.
      const dto = { userId: 1, productId: 2, quantity: 10 };
      const productForThisTest = { ...mockProduct, quantity: 10 };

      userRepo.findOne.mockResolvedValue(mockUser);
      productRepo.findOne.mockResolvedValue(productForThisTest);
      transactionRepo.create.mockReturnValue({ ...dto, id: 1 });
      transactionRepo.save.mockResolvedValue({
        id: 1,
        user: mockUser,
        product: productForThisTest,
        quantity: 10,
      });
      productRepo.save.mockImplementation((p) => Promise.resolve(p));

      await service.create(dto as CreateTransactionDto);

      expect(productForThisTest.quantity).toBe(0);
      expect(productForThisTest.status).toBe(ProductStatus.OUT_OF_STOCK);
    });
  });

  describe('findOne', () => {
    it('should return a transaction when found', async () => {
      const mockTransaction = {
        id: 3,
        user: mockUser,
        product: mockProduct,
        quantity: 5,
      };
      transactionRepo.findOne.mockResolvedValue(mockTransaction);

      const result = await service.findOne(3);

      expect(result.statusCode).toBe(200);
      expect(result.data).toEqual(mockTransaction);
    });

    it('should throw NotFoundException when transaction does not exist', async () => {
      transactionRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne(999999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('should return all transactions with user and product relations', async () => {
      const mockTransactions = [
        { id: 1, user: mockUser, product: mockProduct, quantity: 5 },
      ];
      transactionRepo.find.mockResolvedValue(mockTransactions);

      const result = await service.findAll();

      expect(result.statusCode).toBe(200);
      expect(result.data).toEqual(mockTransactions);
      expect(transactionRepo.find).toHaveBeenCalledWith({
        relations: ['user', 'product'],
      });
    });
  });
});
