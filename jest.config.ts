import { Config } from 'jest';
import { pathsToModuleNameMapper } from 'ts-jest';
import { compilerOptions } from './tsconfig.json';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: './',
  modulePaths: ['<rootDir>'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['**/*.spec.ts'],
  transform: {
    '^.+\\.(ts|tsx)$': 'ts-jest',
  },
  moduleNameMapper: pathsToModuleNameMapper(compilerOptions.paths || {}, {
    prefix: '<rootDir>/',
  }),
  collectCoverageFrom: ['src/**/*.ts'],
  coveragePathIgnorePatterns: [
    '/node_modules/',
    '/dist/',
    '.module.ts',
    '.spec.ts',
    '/dto/',
    '/entities/',
    '/database/migrations/',
    '/database/typeorm.config.ts$',
    '/main.ts$',
    '/product-price-bootstrap.service.ts$',
    '/shared/infrastructure/system-clock.ts$',
  ],
  coverageDirectory: './coverage',
};

export default config;
