import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { PurchaseExclusionReason } from 'src/inventory/enums/purchase-exclusion-reason.enum';

export class UpdatePurchaseEventExclusionDto {
  @IsBoolean()
  excludedFromStats: boolean;

  @IsOptional()
  @IsEnum(PurchaseExclusionReason)
  exclusionReason?: PurchaseExclusionReason | null;
}
