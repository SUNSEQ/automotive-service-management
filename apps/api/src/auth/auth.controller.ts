import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ChangePasswordInput, LoginInput } from '@asm/shared';
import type { SessionUser } from '@asm/shared';
import { ZodPipe } from '../common/zod-pipe';
import { AuthService } from './auth.service';
import { CurrentUser, Public, type AuthedRequest } from './current-user.decorator';
import { SESSION_COOKIE } from './session.guard';

function cookieOptions(): {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: string;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginInput)) body: LoginInput,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { sessionId, user } = await this.auth.login(body.email, body.password, req.ip ?? '');
    res.cookie(SESSION_COOKIE, sessionId, cookieOptions());
    return user;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(req.sessionId as string);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
  }

  @Get('me')
  me(@CurrentUser() user: SessionUser): SessionUser {
    return user;
  }

  @Post('change-password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() user: SessionUser,
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(ChangePasswordInput)) body: ChangePasswordInput,
  ): Promise<void> {
    await this.auth.changePassword(
      user.id,
      req.sessionId as string,
      body.currentPassword,
      body.newPassword,
    );
  }
}
