import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildTypeOrmOptions } from './typeorm.config';

@Module({
    imports: [
        TypeOrmModule.forRootAsync({
                useFactory: (configService: ConfigService) => buildTypeOrmOptions(configService),
                inject: [ConfigService] })
    ]
})
export class DatabaseModule {}
