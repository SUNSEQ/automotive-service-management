import { createParamDecorator, SetMetadata } from '@nestjs/common';
import type { CustomDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { SessionUser } from '@asm/shared';

export const IS_PUBLIC = 'isPublic';
/** Marks a route (or controller) as reachable without a session. */
export const Public = (): CustomDecorator => SetMetadata(IS_PUBLIC, true);

export type AuthedRequest = Request & { user?: SessionUser; sessionId?: string };

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return req.user as SessionUser;
});
