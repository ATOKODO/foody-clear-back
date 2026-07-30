import { BadRequestException } from '@nestjs/common';
import {
  parsePositiveInt,
  parsePositiveNumber,
  parseRequiredString,
  validateDateLocal,
} from './request-value.util';

describe('request value utilities', () => {
  it('parses required strings without surrounding whitespace', () => {
    expect(parseRequiredString('  value ', 'field')).toBe('value');
    expect(() => parseRequiredString('', 'field')).toThrow(BadRequestException);
    expect(() => parseRequiredString(1, 'field')).toThrow(BadRequestException);
  });

  it('parses positive integers and finite positive numbers', () => {
    expect(parsePositiveInt('2', 'id')).toBe(2);
    expect(parsePositiveNumber('2.5', 'qty')).toBe(2.5);
    expect(() => parsePositiveInt(0, 'id')).toThrow(BadRequestException);
    expect(() => parsePositiveNumber(0, 'qty')).toThrow(BadRequestException);
  });

  it('validates and canonicalizes local dates', () => {
    expect(validateDateLocal('2026-02-03', 'date')).toBe('2026-02-03');
    expect(() => validateDateLocal('2026-2-3', 'date')).toThrow(
      BadRequestException,
    );
  });
});
