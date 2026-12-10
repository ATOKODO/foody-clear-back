import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'node:path';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DatabaseModule } from '../src/database/database.module';
import { AddInputDayInventoryAllocations1790946000000 } from '../src/database/migrations/1790946000000-AddInputDayInventoryAllocations';
import { parseApiUrl } from '../src/mcp/api';
import { createFoodyMcpServer } from '../src/mcp/server';

const port = Number(process.env.FOODY_CONTRACT_PG_PORT);
const username = process.env.FOODY_CONTRACT_PG_USER;
if (!Number.isInteger(port) || port < 1 || !username) {
  throw new Error(
    'Set FOODY_CONTRACT_PG_PORT and FOODY_CONTRACT_PG_USER for a local PostgreSQL test server.',
  );
}
const database = `foody_contract_${process.pid}`;
const connection = {
  type: 'postgres' as const,
  host: '127.0.0.1',
  port,
  username,
  password: process.env.FOODY_CONTRACT_PG_PASSWORD ?? '',
};

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...connection,
      database,
      entities: [join(__dirname, '../src/**/*.entity.ts')],
      synchronize: true,
    }),
  ],
})
class ContractDatabaseModule {}

describe('Catalog and stock HTTP contracts with PostgreSQL', () => {
  let app: INestApplication;
  let admin: DataSource;
  let db: DataSource;

  beforeAll(async () => {
    admin = await new DataSource({
      ...connection,
      database: 'postgres',
    }).initialize();
    await admin.query(`CREATE DATABASE "${database}"`);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(DatabaseModule)
      .useModule(ContractDatabaseModule)
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    db = app.get(DataSource);
  });

  afterAll(async () => {
    await app?.close();
    if (admin?.isInitialized) {
      await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
      await admin.destroy();
    }
  });

  async function product(name: string) {
    return (
      await request(app.getHttpServer())
        .post('/product')
        .send({
          name,
          unitType: 'Paquet',
          quantityPerUnit: 100,
          quantityUnit: 'g',
          nutritionValuesCreated: [
            {
              nutritionKey: 'PROTEIN',
              amount: 10,
              unit: 'G',
              reference: 'PER_100G',
            },
          ],
        })
        .expect(201)
    ).body;
  }

  async function inventory(productId: number, qty: number) {
    return (
      await request(app.getHttpServer())
        .post('/inventory')
        .send({
          name: `Stock ${productId} ${qty}`,
          products: [{ productId, qty, qtyUnit: 'g' }],
        })
        .expect(201)
    ).body;
  }

  async function stock(inventoryId: number) {
    return (
      await request(app.getHttpServer())
        .get(`/inventory/${inventoryId}/products`)
        .expect(200)
    ).body;
  }

  it('lets an MCP client find catalog IDs and convert a checked list only once', async () => {
    const { id: productId } = await product('Flocons d’avoine MCP');
    const { id: inventoryId } = await inventory(productId, 25);
    const { body: list } = await request(app.getHttpServer())
      .post('/shopping-list')
      .send({
        name: 'MCP list',
        items: [{ productId, qty: 100, qtyUnit: 'g' }],
      })
      .expect(201);
    const apiUrl = parseApiUrl(await app.getUrl());
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'foody-contract', version: '1.0.0' });
    const server = createFoodyMcpServer(apiUrl);
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const call = (name: string, args: Record<string, unknown>) =>
        client.callTool({ name: `foody_${name}`, arguments: args });
      const lookup = await call('search_products', { query: 'avoine MCP' });
      expect(lookup.structuredContent).toMatchObject({
        data: { items: [{ id: productId }], total: 1, nextOffset: null },
      });

      const generic = await call('save_catalog_organization', {
        record: { kind: 'generic-product', name: 'Avoine MCP' },
      });
      expect(generic.structuredContent).toMatchObject({
        data: { id: expect.any(Number) },
      });
      const { data: genericProduct } = generic.structuredContent as {
        data: { id: number };
      };
      const update = await call('update_product', {
        productId,
        changes: { genericProductId: genericProduct.id },
      });
      expect(update.isError).not.toBe(true);
      expect(
        (await call('get_product', { productId })).structuredContent,
      ).toMatchObject({
        data: { genericProduct: { id: genericProduct.id } },
      });

      const checked = await call('update_shopping_item', {
        listId: list.id,
        itemId: list.items[0].id,
        checked: true,
      });
      expect(checked.structuredContent).toMatchObject({
        data: { items: [{ qtyUnit: 'g', checked: true }] },
      });
      const transfer = () =>
        call('stock_checked_shopping_items', {
          listId: list.id,
          inventoryId,
        });
      const results = await Promise.all([transfer(), transfer()]);
      expect(results.filter((result) => !result.isError)).toHaveLength(1);
      expect(await stock(inventoryId)).toMatchObject([
        { productId, qtyOnHandNormalized: 125 },
      ]);
    } finally {
      await client.close();
    }

    const [readerTransport, readServerTransport] =
      InMemoryTransport.createLinkedPair();
    const reader = new Client({
      name: 'foody-read-contract',
      version: '1.0.0',
    });
    await createFoodyMcpServer(apiUrl, true).connect(readServerTransport);
    await reader.connect(readerTransport);
    try {
      const { tools } = await reader.listTools();
      expect(tools.length).toBeGreaterThan(0);
      expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
      const write = await reader.callTool({
        name: 'foody_create_inventory',
        arguments: { name: 'Read-only write attempt' },
      });
      expect(write.isError).toBe(true);
    } finally {
      await reader.close();
    }
  });

  it('applies and reverts the allocation migration on the isolated schema', async () => {
    const runner = db.createQueryRunner();
    const migration = new AddInputDayInventoryAllocations1790946000000();
    try {
      await migration.down(runner);
      await migration.up(runner);
      await migration.up(runner);
      expect(
        await runner.hasColumn('input_day_item', 'inventoryAllocations'),
      ).toBe(true);
    } finally {
      await runner.release();
    }
  });

  it('deletes all product nutrition rows and persists an empty relation on reload', async () => {
    const created = await product('Nutrition removal');
    const ids = created.nutritionValues.map(
      (value: { id: number }) => value.id,
    );
    expect(ids).toHaveLength(1);
    await request(app.getHttpServer())
      .patch(`/product/${created.id}`)
      .send({ nutritionValuesUpdated: [], nutritionValueIdsToRemove: ids })
      .expect(200);
    const response = await request(app.getHttpServer())
      .get(`/product/${created.id}`)
      .expect(200);
    expect(response.body.nutritionValues).toEqual([]);
    expect(
      await db.query('SELECT id FROM nutrition_value WHERE "productId" = $1', [
        created.id,
      ]),
    ).toEqual([]);
  });

  it('rolls nutrition deletion back if the final product write fails', async () => {
    const created = await product('Rollback nutrition');
    await db.query(
      `CREATE FUNCTION reject_product_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'contract write failure'; END $$`,
    );
    await db.query(
      'CREATE TRIGGER contract_product_failure BEFORE UPDATE ON product FOR EACH ROW EXECUTE FUNCTION reject_product_write()',
    );
    try {
      await request(app.getHttpServer())
        .patch(`/product/${created.id}`)
        .send({
          name: 'Must roll back',
          nutritionValueIdsToRemove: [created.nutritionValues[0].id],
        })
        .expect(500);
      const response = await request(app.getHttpServer())
        .get(`/product/${created.id}`)
        .expect(200);
      expect(response.body.name).toBe('Rollback nutrition');
      expect(response.body.nutritionValues).toHaveLength(1);
    } finally {
      await db.query('DROP TRIGGER contract_product_failure ON product');
      await db.query('DROP FUNCTION reject_product_write()');
    }
  });

  it('manages nutrition through products with the shared enums', async () => {
    const created = await product('Nutrition contract');
    const response = await request(app.getHttpServer())
      .patch(`/product/${created.id}`)
      .send({
        nutritionValuesCreated: [
          {
            nutritionKey: 'FAT',
            amount: 2,
            unit: 'G',
            reference: 'PER_100ML',
          },
        ],
      })
      .expect(200);
    expect(response.body.nutritionValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          nutritionKey: 'FAT',
          unit: 'G',
          reference: 'PER_100ML',
        }),
      ]),
    );
    await request(app.getHttpServer())
      .patch(`/product/${created.id}`)
      .send({
        nutritionValuesCreated: [
          { label: 'Fat', amount: 2, unit: 'g', per: 100 },
        ],
      })
      .expect(400);
  });

  it('does not expose standalone nutrition CRUD endpoints', async () => {
    await request(app.getHttpServer()).get('/nutrition-value').expect(404);
    await request(app.getHttpServer()).get('/nutrition-value/1').expect(404);
    await request(app.getHttpServer())
      .post('/nutrition-value')
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .patch('/nutrition-value/1')
      .send({})
      .expect(404);
    await request(app.getHttpServer()).delete('/nutrition-value/1').expect(404);
  });

  it('consumes pooled stocks, preserves allocations on edit and restores exact quantities', async () => {
    const created = await product('Split stock');
    const first = await inventory(created.id, 60);
    const second = await inventory(created.id, 50);
    const response = await request(app.getHttpServer())
      .post('/input-days/2026-10-01/items')
      .send({
        productId: created.id,
        inventoryIds: [first.id, second.id],
        qty: 100,
        qtyUnit: 'g',
      })
      .expect(201);
    expect(response.body.inventoryAllocations).toEqual([
      { inventoryId: first.id, qtyNormalized: 60 },
      { inventoryId: second.id, qtyNormalized: 40 },
    ]);
    expect((await stock(first.id))[0].qtyOnHandNormalized).toBe(0);
    expect((await stock(second.id))[0].qtyOnHandNormalized).toBe(10);
    await request(app.getHttpServer())
      .patch(`/input-days/2026-10-01/items/${response.body.id}`)
      .send({ qty: 105 })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/input-days/2026-10-01/items/${response.body.id}`)
      .expect(200);
    expect((await stock(first.id))[0].qtyOnHandNormalized).toBe(60);
    expect((await stock(second.id))[0].qtyOnHandNormalized).toBe(50);
  });

  it('rolls back a failed bulk request and serializes concurrent consumption', async () => {
    const created = await product('Atomic stock');
    const first = await inventory(created.id, 60);
    const second = await inventory(created.id, 50);
    const entry = {
      productId: created.id,
      inventoryIds: [first.id, second.id],
      qty: 100,
      qtyUnit: 'g',
    };
    await request(app.getHttpServer())
      .post('/input-days/2026-10-02/items/bulk')
      .send({ items: [entry, entry] })
      .expect(400);
    expect((await stock(first.id))[0].qtyOnHandNormalized).toBe(60);
    expect((await stock(second.id))[0].qtyOnHandNormalized).toBe(50);
    const response = await request(app.getHttpServer())
      .get('/input-days/2026-10-02')
      .expect(200);
    expect(response.body.items).toEqual([]);
    const results = await Promise.all([
      request(app.getHttpServer())
        .post('/input-days/2026-10-02/items')
        .send(entry),
      request(app.getHttpServer())
        .post('/input-days/2026-10-02/items')
        .send(entry),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    expect(
      (await stock(first.id))[0].qtyOnHandNormalized +
        (await stock(second.id))[0].qtyOnHandNormalized,
    ).toBe(10);
  });

  it('restores a consumed product after its inventory was emptied', async () => {
    const created = await product('Emptied source');
    const source = await inventory(created.id, 100);
    const response = await request(app.getHttpServer())
      .post('/input-days/2026-10-03/items')
      .send({
        productId: created.id,
        inventoryIds: [source.id],
        qty: 60,
        qtyUnit: 'g',
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/inventory/${source.id}/products/reconcile`)
      .send({ products: [] })
      .expect(200);
    expect(await stock(source.id)).toEqual([]);
    await request(app.getHttpServer())
      .delete(`/input-days/2026-10-03/items/${response.body.id}`)
      .expect(200);
    expect((await stock(source.id))[0].qtyOnHandNormalized).toBe(60);
  });

  it('restores surviving sources when one source inventory was deleted', async () => {
    const created = await product('Deleted source');
    const first = await inventory(created.id, 60);
    const second = await inventory(created.id, 50);
    const response = await request(app.getHttpServer())
      .post('/input-days/2026-10-04/items')
      .send({
        productId: created.id,
        inventoryIds: [first.id, second.id],
        qty: 100,
        qtyUnit: 'g',
      })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/inventory/${first.id}`)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/input-days/2026-10-04/items/${response.body.id}`)
      .expect(200);
    expect((await stock(second.id))[0].qtyOnHandNormalized).toBe(50);
  });
});
