import type { NextFunction, Request, Response } from 'express';
import type { ApiError } from '@asm/shared';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Express middleware: mutating requests must carry `X-Requested-With: asm`. */
export function csrfMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (MUTATING.has(req.method) && req.header('x-requested-with') !== 'asm') {
    const body: ApiError = {
      code: 'CSRF_HEADER_MISSING',
      message: 'Missing X-Requested-With header',
    };
    res.status(403).json(body);
    return;
  }
  next();
}
