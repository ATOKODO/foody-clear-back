import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInputDayExternalEntries1785422400000 implements MigrationInterface {
  name = 'AddInputDayExternalEntries1785422400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_type WHERE typname = 'input_day_external_entry_paymentstatus_enum'
        ) THEN
          CREATE TYPE "input_day_external_entry_paymentstatus_enum" AS ENUM ('paid', 'free', 'refunded');
        END IF;
      END
      $$;
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "input_day_external_entry" (
        "id" SERIAL NOT NULL,
        "inputDayId" integer NOT NULL,
        "slotId" integer,
        "slotKey" text,
        "name" character varying(120) NOT NULL,
        "restaurantName" character varying(120),
        "note" text,
        "paymentStatus" "input_day_external_entry_paymentstatus_enum" NOT NULL DEFAULT 'paid',
        "priceAmount" double precision,
        "energyKcal" double precision NOT NULL,
        "proteins" double precision NOT NULL,
        "carbs" double precision NOT NULL,
        "lipids" double precision NOT NULL,
        "insertedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "occurredAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_input_day_external_entry" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_input_day_external_entry_input_day'
        ) THEN
          ALTER TABLE "input_day_external_entry"
            ADD CONSTRAINT "FK_input_day_external_entry_input_day"
            FOREIGN KEY ("inputDayId") REFERENCES "input_day"("id") ON DELETE CASCADE;
        END IF;
      END
      $$;
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_input_day_external_entry_slot'
        ) THEN
          ALTER TABLE "input_day_external_entry"
            ADD CONSTRAINT "FK_input_day_external_entry_slot"
            FOREIGN KEY ("slotId") REFERENCES "slot"("id") ON DELETE SET NULL;
        END IF;
      END
      $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_input_day_external_entry_input_day" ON "input_day_external_entry" ("inputDayId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_input_day_external_entry_occurred_at" ON "input_day_external_entry" ("occurredAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_input_day_external_entry_occurred_at"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_input_day_external_entry_input_day"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "input_day_external_entry"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "input_day_external_entry_paymentstatus_enum"`,
    );
  }
}
