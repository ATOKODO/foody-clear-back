import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { OpenFoodFactsModule } from './open-food-facts.module';

describe('Open Food Facts HTTP reads', () => {
  let app: INestApplication;
  let fetchMock: jest.SpyInstance;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [OpenFoodFactsModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            status: 1,
            product: { product_name: 'Read-only product' },
          }),
          { status: 200 },
        ),
      ),
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app.close();
  });

  it('exposes the read route without requiring the product database', async () => {
    await request(app.getHttpServer())
      .get('/open-food-facts/products/3017624010701')
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({
          barcode: '3017624010701',
          name: 'Read-only product',
          nutritionValues: [],
        });
      });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns HTTP 400 before calling the upstream API for an invalid barcode', async () => {
    await request(app.getHttpServer())
      .get('/open-food-facts/products/invalid')
      .expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expose a write endpoint', async () => {
    await request(app.getHttpServer())
      .post('/open-food-facts/products/3017624010701')
      .send({ name: 'Overwrite' })
      .expect(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
