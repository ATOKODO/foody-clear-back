import { Module } from '@nestjs/common';
import { MetaModule as LegacyMetaModule } from 'src/meta/meta.module';
import { StatisticsModule as LegacyStatisticsModule } from 'src/statistics/statistics.module';

@Module({
  imports: [LegacyMetaModule, LegacyStatisticsModule],
})
export class ReportingModule {}
