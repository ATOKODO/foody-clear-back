import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInputDayInventoryAllocations1790946000000 implements MigrationInterface {
  name = 'AddInputDayInventoryAllocations1790946000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "input_day_item" ADD COLUMN IF NOT EXISTS "inventoryAllocations" jsonb',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "input_day_item" DROP COLUMN IF EXISTS "inventoryAllocations"',
    );
  }
}
