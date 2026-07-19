import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';

function parseBooleanEnv(
  value: string | undefined,
  defaultValue: boolean,
): boolean {
  if (value == null) {
    return defaultValue;
  }

  return value.trim().toLowerCase() === 'true';
}

async function initializeDatabase(dataSource: DataSource): Promise<void> {
  const logger = new Logger('DatabaseInit');
  const autoSyncOnEmpty = parseBooleanEnv(
    process.env.AUTO_SYNC_ON_EMPTY_DB,
    true,
  );
  const autoRunMigrations = parseBooleanEnv(process.env.RUN_MIGRATIONS, true);
  const rows = await dataSource.query<Array<{ tableCount: number | string }>>(`
    SELECT COUNT(*)::int AS "tableCount"
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
  `);
  const tableCount = Number(rows[0]?.tableCount ?? 0);

  if (tableCount === 0) {
    if (!autoSyncOnEmpty) {
      throw new Error(
        'Database is empty and AUTO_SYNC_ON_EMPTY_DB is disabled. Enable schema sync or provide an initialized database.',
      );
    }

    logger.warn('Empty public schema detected, synchronizing entity schema');
    await dataSource.synchronize();
    return;
  }

  if (autoRunMigrations) {
    logger.log('Running pending database migrations');
    await dataSource.runMigrations();
  }
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await initializeDatabase(app.get(DataSource));
  app.enableCors({
    origin: '*',
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204,
  });
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
