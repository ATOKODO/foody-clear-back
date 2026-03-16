import { IsInt, IsOptional, Min } from 'class-validator';

export class SetInputDayTemplateDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  templateId?: number | null;
}
