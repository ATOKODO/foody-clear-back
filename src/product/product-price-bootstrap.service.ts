import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ProductPricingService } from './product-pricing.service';

@Injectable()
export class ProductPriceBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProductPriceBootstrapService.name);

  /** Creates the bootstrap hook with the shared pricing service. */
  constructor(private readonly productPricingService: ProductPricingService) {}

  /** Backfills missing legacy price versions once the application is ready. */
  async onApplicationBootstrap(): Promise<void> {
    const createdCount =
      await this.productPricingService.bootstrapBaselineVersions();
    if (createdCount > 0) {
      this.logger.log(
        `Created ${createdCount} baseline product price version(s)`,
      );
    }
  }
}
