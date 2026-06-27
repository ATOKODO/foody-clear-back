import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCycleDefaultSlots1761418800000 implements MigrationInterface {
  name = 'AddCycleDefaultSlots1761418800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cycle_default_slots" (
        "cycleId" integer NOT NULL,
        "slotId" integer NOT NULL,
        CONSTRAINT "PK_cycle_default_slots" PRIMARY KEY ("cycleId", "slotId"),
        CONSTRAINT "FK_cycle_default_slots_cycle" FOREIGN KEY ("cycleId") REFERENCES "cycle"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_cycle_default_slots_slot" FOREIGN KEY ("slotId") REFERENCES "slot"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cycle_default_slots_cycle" ON "cycle_default_slots" ("cycleId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cycle_default_slots_slot" ON "cycle_default_slots" ("slotId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cycle_default_slots"`);
  }
}
