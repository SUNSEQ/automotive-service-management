import type { PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { AppError } from './app-errors';

export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppError(
        400,
        'VALIDATION_FAILED',
        'Request validation failed',
        result.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }
    return result.data;
  }
}
