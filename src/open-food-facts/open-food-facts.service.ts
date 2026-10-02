import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  asRecord,
  FoodFactsProduct,
  mapFoodFactsProduct,
} from './open-food-facts.mapper';

const FIELDS =
  'product_name,product_name_fr,brands,quantity,product_quantity,product_quantity_unit,ingredients_text,ingredients_text_fr,allergens_tags,nutrition_grades,nutriments,image_front_url';
const CACHE_TTL_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 200;

@Injectable()
export class OpenFoodFactsService {
  private readonly cache = new Map<
    string,
    { expires: number; product: FoodFactsProduct | null }
  >();
  private readonly pending = new Map<string, Promise<FoodFactsProduct>>();
  private requests: number[] = [];

  constructor(private readonly config: ConfigService) {}

  lookup(barcode: string): Promise<FoodFactsProduct> {
    if (!/^(?:\d{8}|\d{12,14})$/.test(barcode)) {
      throw new BadRequestException(
        'Code-barres invalide : saisissez 8, 12, 13 ou 14 chiffres.',
      );
    }
    const cached = this.cache.get(barcode);
    if (cached && cached.expires > Date.now()) {
      if (!cached.product)
        throw new NotFoundException(
          'Produit introuvable dans Open Food Facts.',
        );
      return Promise.resolve(cached.product);
    }
    const existing = this.pending.get(barcode);
    if (existing) return existing;
    this.requests = this.requests.filter((time) => time > Date.now() - 60_000);
    if (this.requests.length >= 15) {
      throw new HttpException(
        'Trop de recherches. Réessayez dans une minute.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.requests.push(Date.now());
    const request = this.fetchProduct(barcode).finally(() =>
      this.pending.delete(barcode),
    );
    this.pending.set(barcode, request);
    return request;
  }

  private async fetchProduct(barcode: string): Promise<FoodFactsProduct> {
    const staging =
      this.config.get<string>('OPEN_FOOD_FACTS_ENV') === 'staging';
    const base = staging
      ? 'https://world.openfoodfacts.net'
      : 'https://world.openfoodfacts.org';
    const url = new URL(`/api/v2/product/${barcode}.json`, base);
    url.searchParams.set('fields', FIELDS);
    url.searchParams.set('lc', 'fr');
    let response: Response;
    let data: unknown;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent':
            this.config.get<string>('OPEN_FOOD_FACTS_USER_AGENT') ||
            'FoodyClear/1.0.0-alpha.1 (https://github.com/ATOKODO/foody-clear-back)',
          ...(staging ? { Authorization: 'Basic b2ZmOm9mZg==' } : {}),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 404) {
        this.remember(barcode, null);
        throw new NotFoundException(
          'Produit introuvable dans Open Food Facts.',
        );
      }
      if (response.status === 429)
        throw new HttpException(
          'Open Food Facts limite les recherches. Réessayez dans une minute.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      if (!response.ok)
        throw new ServiceUnavailableException(
          'Open Food Facts est temporairement indisponible.',
        );
      data = await response.json();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const errorName = asRecord(error)?.name;
      if (errorName === 'TimeoutError' || errorName === 'AbortError') {
        throw new GatewayTimeoutException(
          'Open Food Facts met trop de temps à répondre. Réessayez.',
        );
      }
      throw new ServiceUnavailableException(
        'Impossible de joindre Open Food Facts. Vérifiez la connexion et réessayez.',
      );
    }
    const payload = asRecord(data);
    if (payload?.status === 0) {
      this.remember(barcode, null);
      throw new NotFoundException('Produit introuvable dans Open Food Facts.');
    }
    const product = asRecord(payload?.product);
    if (payload?.status !== 1 || !product)
      throw new BadGatewayException('Réponse Open Food Facts invalide.');
    const result = mapFoodFactsProduct(barcode, product);
    this.remember(barcode, result);
    return result;
  }

  private remember(barcode: string, product: FoodFactsProduct | null): void {
    this.cache.delete(barcode);
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const [oldest] = this.cache.keys();
      this.cache.delete(oldest);
    }
    this.cache.set(barcode, { product, expires: Date.now() + CACHE_TTL_MS });
  }
}
