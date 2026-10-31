import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { notFound } from './app-errors';

export const isUuid = (value: unknown): value is string =>
  z.string().uuid().safeParse(value).success;

/** Path-param pipe: malformed ids are reported as missing (404), not as validation errors. */
export class ParseUuidPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    if (!isUuid(value)) throw notFound();
    return value;
  }
}
