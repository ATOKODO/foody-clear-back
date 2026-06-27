import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTemplateItemPreferredTime1761415200000 implements MigrationInterface {
  name = 'AddTemplateItemPreferredTime1761415200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "template_item" ADD COLUMN IF NOT EXISTS "preferredTime" TIME NOT NULL DEFAULT '06:00:00'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP COLUMN IF EXISTS "preferredTime"`,
    );
  }
}
