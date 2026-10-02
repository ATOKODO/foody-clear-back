import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OpenFoodFactsService } from './open-food-facts.service';

describe('OpenFoodFactsService', () => {
  let service: OpenFoodFactsService;
  let fetchMock: jest.SpyInstance;
  const found = {
    status: 1,
    product: {
      product_name: 'Test',
      quantity: '500 g',
      product_quantity: 500,
      product_quantity_unit: 'g',
    },
  };
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    service = new OpenFoodFactsService(
      new ConfigService({
        OPEN_FOOD_FACTS_USER_AGENT: 'FoodyClear/1.0 (contact@example.com)',
      }),
    );
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(respond(found)));
  });
  afterEach(() => jest.restoreAllMocks());

  it('only reads the requested product with limited fields and a custom User-Agent', async () => {
    const product = await service.lookup('3017624010701');
    const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.origin).toBe('https://world.openfoodfacts.org');
    expect(url.pathname).toBe('/api/v2/product/3017624010701.json');
    expect(url.searchParams.get('fields')).toContain('nutriments');
    expect(options.method).toBe('GET');
    expect(options.headers).toMatchObject({
      'User-Agent': 'FoodyClear/1.0 (contact@example.com)',
    });
    expect(product.name).toBe('Test');
  });

  it('rejects invalid barcodes before making an external call', () => {
    for (const barcode of [
      'abc',
      '123',
      '123456789',
      '../12345678',
      '123456789012345',
      'https://example.com',
    ]) {
      expect(() => service.lookup(barcode)).toThrow(BadRequestException);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deduplicates simultaneous reads and caches their normalized result', async () => {
    let release!: (response: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const first = service.lookup('3017624010701');
    const second = service.lookup('3017624010701');
    expect(first).toBe(second);
    release(respond(found));
    await first;
    await service.lookup('3017624010701');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('expires cached results after ten minutes', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await service.lookup('3017624010701');
    clock.mockReturnValue(1_600_001);
    await service.lookup('3017624010701');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns and caches not-found responses, including HTTP 404', async () => {
    fetchMock.mockResolvedValueOnce(respond({ status: 0 }));
    await expect(service.lookup('3017624010701')).rejects.toThrow(
      NotFoundException,
    );
    expect(() => service.lookup('3017624010701')).toThrow(NotFoundException);
    fetchMock.mockResolvedValueOnce(respond({}, 404));
    await expect(service.lookup('12345678')).rejects.toThrow(NotFoundException);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps rate limits, outages, malformed payloads and timeouts without caching failures', async () => {
    fetchMock.mockResolvedValueOnce(respond({}, 429));
    await expect(service.lookup('3017624010701')).rejects.toMatchObject({
      status: 429,
    });
    fetchMock.mockResolvedValueOnce(respond({}, 503));
    await expect(service.lookup('3017624010701')).rejects.toThrow(
      ServiceUnavailableException,
    );
    fetchMock.mockResolvedValueOnce(respond({ status: 1 }));
    await expect(service.lookup('3017624010701')).rejects.toThrow(
      BadGatewayException,
    );
    fetchMock.mockRejectedValueOnce(
      new DOMException('timeout', 'TimeoutError'),
    );
    await expect(service.lookup('3017624010701')).rejects.toThrow(
      GatewayTimeoutException,
    );
    fetchMock.mockRejectedValueOnce(new TypeError('network failure'));
    await expect(service.lookup('3017624010701')).rejects.toThrow(
      ServiceUnavailableException,
    );
    await expect(service.lookup('3017624010701')).resolves.toMatchObject({
      name: 'Test',
    });
  });

  it('limits uncached upstream reads to fifteen per minute while allowing cached products', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    for (let i = 0; i < 15; i++) await service.lookup(String(10_000_000 + i));
    expect(() => service.lookup('20000000')).toThrow(HttpException);
    await service.lookup('10000000');
    expect(fetchMock).toHaveBeenCalledTimes(15);
    clock.mockReturnValue(1_060_001);
    await service.lookup('20000000');
    expect(fetchMock).toHaveBeenCalledTimes(16);
  });

  it('uses the documented staging host and basic authentication when configured', async () => {
    service = new OpenFoodFactsService(
      new ConfigService({ OPEN_FOOD_FACTS_ENV: 'staging' }),
    );
    await service.lookup('3017624010701');
    const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.origin).toBe('https://world.openfoodfacts.net');
    expect(options.headers).toMatchObject({
      Authorization: 'Basic b2ZmOm9mZg==',
    });
  });
});
