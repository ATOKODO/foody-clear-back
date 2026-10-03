import { Type } from '@nestjs/common';
import { MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ProductController } from 'src/product/product.controller';
import { CatalogModule } from './catalog.module';

describe('CatalogModule routes', () => {
  it('keeps product management without standalone nutrition routes', () => {
    const imports: Type<unknown>[] = Reflect.getMetadata(
      MODULE_METADATA.IMPORTS,
      CatalogModule,
    );
    const controllers: Type<unknown>[] = imports.flatMap(
      (module) =>
        Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? [],
    );

    expect(controllers).toContain(ProductController);
    const paths = controllers.flatMap((controller) =>
      Reflect.getMetadata(PATH_METADATA, controller),
    );
    expect(paths).toContain('product');
    expect(paths).not.toContain('nutrition-value');
  });
});
