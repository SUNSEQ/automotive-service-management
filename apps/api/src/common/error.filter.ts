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

    if (exception instanceof HttpException && exception.getStatus() < 500) {
      const status = exception.getStatus();
      const code = STATUS_CODES[status];
      if (code) {
        res.status(status).json({ code, message: exception.message } satisfies ApiError);
        return;
      }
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
