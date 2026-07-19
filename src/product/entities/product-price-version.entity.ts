import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from './product.entity';
import { ProductPriceUnit } from '../enums/product-price-unit.enum';

@Entity()
@Index(
  'IDX_product_price_version_product_effective_from',
  ['productId', 'effectiveFrom'],
  {
    unique: true,
  },
)
export class ProductPriceVersion {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  productId: number;

  @ManyToOne(() => Product, (product) => product.priceVersions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @Column('float')
  price: number;

  @Column({ type: 'enum', enum: ProductPriceUnit })
  priceUnit: ProductPriceUnit;

  @Column({ type: 'timestamptz' })
  effectiveFrom: Date;

  @Column({ type: 'timestamptz', nullable: true })
  effectiveTo: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
