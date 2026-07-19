import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCycleDefaultTemplate1782565200000 implements MigrationInterface {
  name = 'AddCycleDefaultTemplate1782565200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cycle" ADD COLUMN IF NOT EXISTS "defaultTemplateId" integer`,
    );
    await queryRunner.query(
      `
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'FK_cycle_default_template'
          ) THEN
            ALTER TABLE "cycle"
              ADD CONSTRAINT "FK_cycle_default_template"
              FOREIGN KEY ("defaultTemplateId") REFERENCES "template"("id") ON DELETE SET NULL;
          END IF;
        END
        $$;
      `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cycle_default_template" ON "cycle" ("defaultTemplateId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_cycle_default_template"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cycle" DROP CONSTRAINT IF EXISTS "FK_cycle_default_template"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cycle" DROP COLUMN IF EXISTS "defaultTemplateId"`,
    );
  }
}
