import { BadRequestException } from '@nestjs/common';
import { DateTime } from 'luxon';

/** Parses a required string and removes surrounding whitespace. */
export function parseRequiredString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a string`);
  }

  const normalized = value.trim();
  if (!normalized.length) {
    throw new BadRequestException(`${field} must not be empty`);
  }

  return normalized;
}

/** Parses an integer identifier greater than or equal to one. */
export function parsePositiveInt(value: unknown, field: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException(`${field} must be an integer >= 1`);
  }

  return parsed;
}

/** Parses a finite number that must be strictly positive. */
export function parsePositiveNumber(value: unknown, field: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new BadRequestException(`${field} must be a number > 0`);
  }

  return parsed;
}

/** Validates and canonicalizes a local date in YYYY-MM-DD format. */
export function validateDateLocal(value: string, field: string): string {
  const dateTime = DateTime.fromISO(value);
  if (!dateTime.isValid || value.length !== 10) {
    throw new BadRequestException(
      `${field} must be a local date in YYYY-MM-DD format`,
    );
  }

  return dateTime.toFormat('yyyy-LL-dd');
}
