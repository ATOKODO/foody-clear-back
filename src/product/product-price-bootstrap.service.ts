import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ProductPricingService } from './product-pricing.service';

@Injectable()
export class ProductPriceBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProductPriceBootstrapService.name);

  constructor(private readonly productPricingService: ProductPricingService) {}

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
