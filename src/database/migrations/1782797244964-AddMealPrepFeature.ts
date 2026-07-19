import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMealPrepFeature1782797244964 implements MigrationInterface {
  name = 'AddMealPrepFeature1782797244964';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prepared_dish" (
        "id" SERIAL NOT NULL,
        "name" text NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_prepared_dish_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prepared_dish_item" (
        "id" SERIAL NOT NULL,
        "dishId" integer NOT NULL,
        "productId" integer NOT NULL,
        "qty" double precision NOT NULL,
        "qtyUnit" "template_item_qtyunit_enum",
        "qtyNormalized" double precision,
        CONSTRAINT "PK_prepared_dish_item_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_prepared_dish_item_dish" FOREIGN KEY ("dishId") REFERENCES "prepared_dish"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_prepared_dish_item_product" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prepared_meal" (
        "id" SERIAL NOT NULL,
        "name" text NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_prepared_meal_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prepared_meal_item" (
        "id" SERIAL NOT NULL,
        "mealId" integer NOT NULL,
        "itemType" text NOT NULL,
        "productId" integer,
        "dishId" integer,
        "qty" double precision NOT NULL,
        "qtyUnit" "template_item_qtyunit_enum",
        "qtyNormalized" double precision,
        CONSTRAINT "PK_prepared_meal_item_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_prepared_meal_item_meal" FOREIGN KEY ("mealId") REFERENCES "prepared_meal"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_prepared_meal_item_product" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_prepared_meal_item_dish" FOREIGN KEY ("dishId") REFERENCES "prepared_dish"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `ALTER TABLE "template_item" ADD COLUMN IF NOT EXISTS "itemType" text NOT NULL DEFAULT 'product'`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" ADD COLUMN IF NOT EXISTS "dishId" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" ADD COLUMN IF NOT EXISTS "mealId" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" ALTER COLUMN "productId" DROP NOT NULL`,
    );

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_template_item_dish'
        ) THEN
          ALTER TABLE "template_item"
          ADD CONSTRAINT "FK_template_item_dish"
          FOREIGN KEY ("dishId") REFERENCES "prepared_dish"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_template_item_meal'
        ) THEN
          ALTER TABLE "template_item"
          ADD CONSTRAINT "FK_template_item_meal"
          FOREIGN KEY ("mealId") REFERENCES "prepared_meal"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP CONSTRAINT IF EXISTS "FK_template_item_meal"`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP CONSTRAINT IF EXISTS "FK_template_item_dish"`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP COLUMN IF EXISTS "mealId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP COLUMN IF EXISTS "dishId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" DROP COLUMN IF EXISTS "itemType"`,
    );
    await queryRunner.query(
      `ALTER TABLE "template_item" ALTER COLUMN "productId" SET NOT NULL`,
    );

    await queryRunner.query(`DROP TABLE IF EXISTS "prepared_meal_item"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "prepared_meal"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "prepared_dish_item"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "prepared_dish"`);
  }
}
