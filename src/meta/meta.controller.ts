import { Controller, Get } from '@nestjs/common';
import { MetaService } from './meta.service';
import { QuantityUnitMeta } from './meta.types';

@Controller('meta')
export class MetaController {
  constructor(private readonly metaService: MetaService) {}

  @Get('quantity-units')
  getQuantityUnits(): QuantityUnitMeta[] {
    return this.metaService.getQuantityUnits();
  }
}

