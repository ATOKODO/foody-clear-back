import { MigrationInterface, QueryRunner } from 'typeorm';

export class ActivatePurchaseAccountingModes1761422400000 implements MigrationInterface {
  name = 'ActivatePurchaseAccountingModes1761422400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "inventory_purchase_event_pricingstatus_enum" ADD VALUE IF NOT EXISTS 'free'`,
    );
    await queryRunner.query(
      `ALTER TYPE "inventory_purchase_event_pricingstatus_enum" ADD VALUE IF NOT EXISTS 'excluded'`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" ADD COLUMN IF NOT EXISTS "excludedFromStats" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_type WHERE typname = 'inventory_purchase_event_exclusionreason_enum'
          ) THEN
            CREATE TYPE "inventory_purchase_event_exclusionreason_enum" AS ENUM ('refunded', 'manual', 'other');
          END IF;
        END
        $$;
      `,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" ADD COLUMN IF NOT EXISTS "exclusionReason" "inventory_purchase_event_exclusionreason_enum"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" DROP COLUMN "exclusionReason"`,
    );
    await queryRunner.query(
      `DROP TYPE "inventory_purchase_event_exclusionreason_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" DROP COLUMN "excludedFromStats"`,
    );
    await queryRunner.query(
      `UPDATE "inventory_purchase_event" SET "pricingStatus" = 'complete' WHERE "pricingStatus" IN ('free', 'excluded')`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" ALTER COLUMN "pricingStatus" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TYPE "inventory_purchase_event_pricingstatus_enum" RENAME TO "inventory_purchase_event_pricingstatus_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "inventory_purchase_event_pricingstatus_enum" AS ENUM ('complete', 'incomplete')`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" ALTER COLUMN "pricingStatus" TYPE "inventory_purchase_event_pricingstatus_enum" USING "pricingStatus"::text::"inventory_purchase_event_pricingstatus_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_purchase_event" ALTER COLUMN "pricingStatus" SET DEFAULT 'complete'`,
    );
    await queryRunner.query(
      `DROP TYPE "inventory_purchase_event_pricingstatus_enum_old"`,
    );
  }
}
