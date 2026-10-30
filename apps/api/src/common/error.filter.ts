import { randomUUID } from 'node:crypto';
import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { ApiError, ErrorCode } from '@asm/shared';
import { AppError } from './app-errors';
import { logger } from './logger';

const STATUS_CODES: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  429: 'RATE_LIMITED',
};

/** Status of a 4xx HttpException or a plain error carrying `status`/`statusCode` (e.g. body-parser). */
function clientErrorStatus(exception: unknown): number | undefined {
  if (exception instanceof HttpException) {
    const s = exception.getStatus();
    return s >= 400 && s < 500 ? s : undefined;
  }
  if (typeof exception === 'object' && exception !== null) {
    const e = exception as { status?: unknown; statusCode?: unknown };
    for (const s of [e.status, e.statusCode]) {
      if (typeof s === 'number' && s >= 400 && s < 500) return s;
    }
  }
  return undefined;
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof AppError) {
      const body: ApiError = { code: exception.code, message: exception.message };
      if (exception.fieldErrors) body.fieldErrors = exception.fieldErrors;
      res.status(exception.status).json(body);
      return;
    }

    const status = clientErrorStatus(exception);
    if (status !== undefined) {
      const isParseError = (exception as { type?: unknown }).type === 'entity.parse.failed';
      const code: ErrorCode = isParseError
        ? 'VALIDATION_FAILED'
        : (STATUS_CODES[status] ?? 'BAD_REQUEST');
      const message = isParseError
        ? 'Malformed request body'
        : exception instanceof Error
          ? exception.message
          : 'Bad request';
      res.status(status).json({ code, message } satisfies ApiError);
      return;
    }

    const correlationId = randomUUID();
    logger.error({ err: exception, correlationId }, 'Unhandled exception');
    const body: ApiError = {
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
      correlationId,
    };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
