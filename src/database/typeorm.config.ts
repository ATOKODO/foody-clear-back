import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource, DataSourceOptions } from 'typeorm';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

loadEnv({ path: join(process.cwd(), '.env'), quiet: true });

type ConfigReader = {
  get<T = string>(key: string): T | undefined;
  getOrThrow<T = string>(key: string): T;
};

function readConfigValue(
  key: string,
  configService?: ConfigReader,
  fallback?: string,
): string {
  const value = configService?.get<string>(key) ?? process.env[key] ?? fallback;
  if (value == null) {
    throw new Error(`Missing TypeORM configuration value: ${key}`);
  }

  return String(value);
}

function parseBoolean(value: string): boolean {
  return value.trim().toLowerCase() === 'true';
}

export function buildTypeOrmOptions(
  configService?: ConfigReader,
): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    host: readConfigValue('POSTGRES_HOST', configService),
    port: Number(readConfigValue('POSTGRES_PORT', configService)),
    database: readConfigValue('POSTGRES_DB', configService),
    username: readConfigValue('POSTGRES_USER', configService),
    password: readConfigValue('POSTGRES_PASSWORD', configService),
    autoLoadEntities: true,
    synchronize: parseBoolean(readConfigValue('SYNC', configService, 'false')),
    migrationsTableName: 'typeorm_migrations',
    migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
    entities: [join(__dirname, '..', '**', '*.entity{.ts,.js}')],
  };
}

export function buildTypeOrmDataSourceOptions(): DataSourceOptions {
  return buildTypeOrmOptions() as DataSourceOptions;
}

export default new DataSource(buildTypeOrmDataSourceOptions());
