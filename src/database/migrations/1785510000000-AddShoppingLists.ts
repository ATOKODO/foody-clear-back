import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddShoppingLists1785510000000 implements MigrationInterface {
  name = 'AddShoppingLists1785510000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shopping_list" (
        "id" SERIAL NOT NULL,
        "name" character varying NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shopping_list_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shopping_list_item" (
        "id" SERIAL NOT NULL,
        "shoppingListId" integer NOT NULL,
        "productId" integer NOT NULL,
        "qty" double precision NOT NULL,
        "qtyUnit" "template_item_qtyunit_enum",
        "checked" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_shopping_list_item_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shopping_list_item_list" FOREIGN KEY ("shoppingListId") REFERENCES "shopping_list"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_shopping_list_item_product" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shopping_list_template" (
        "id" SERIAL NOT NULL,
        "name" character varying NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shopping_list_template_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shopping_list_template_item" (
        "id" SERIAL NOT NULL,
        "templateId" integer NOT NULL,
        "productId" integer NOT NULL,
        "qty" double precision NOT NULL,
        "qtyUnit" "template_item_qtyunit_enum",
        CONSTRAINT "PK_shopping_list_template_item_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shopping_list_template_item_template" FOREIGN KEY ("templateId") REFERENCES "shopping_list_template"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_shopping_list_template_item_product" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shopping_list_item_list_id" ON "shopping_list_item" ("shoppingListId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shopping_list_item_product_id" ON "shopping_list_item" ("productId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shopping_list_template_item_template_id" ON "shopping_list_template_item" ("templateId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shopping_list_template_item_product_id" ON "shopping_list_template_item" ("productId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shopping_list_template_item_product_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shopping_list_template_item_template_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shopping_list_item_product_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shopping_list_item_list_id"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "shopping_list_template_item"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "shopping_list_template"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shopping_list_item"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shopping_list"`);
  }
}
