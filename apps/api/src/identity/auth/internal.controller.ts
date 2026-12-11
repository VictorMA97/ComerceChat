import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { MerchantPrincipal } from '@comercechat/auth-client';
import { InternalAuthGuard } from '@comercechat/service-kit';
import { ArrayMaxSize, IsArray, IsString, IsUUID, MaxLength } from 'class-validator';
import { IdentityDirectory } from '../public/identity-directory.js';
import { AuthService } from './auth.service.js';

class VerifySessionDto {
  @IsString() @MaxLength(4096) token: string;
}

class MerchantUserIdsDto {
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids: string[];
}

/**
 * Validación de sesiones del panel para otros servicios (HttpMerchantSessionVerifier de
 * @comercechat/auth-client, MIGRACION §3.3). Mismos criterios que en proceso: rol, estado y doble
 * factor leídos al momento.
 */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/sessions')
export class IdentityInternalController {
  constructor(private readonly auth: AuthService) {}

  @Post('merchant')
  @HttpCode(200)
  async merchant(@Body() dto: VerifySessionDto): Promise<{ principal: MerchantPrincipal | null }> {
    return { principal: await this.auth.verifyMerchantToken(dto.token) };
  }
}

/** Datos de los usuarios de comercio para otros servicios (audit: emails de los actores). */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/merchant-users')
export class MerchantUsersInternalController {
  constructor(private readonly identity: IdentityDirectory) {}

  /** Email de cada usuario pedido; los que no existen no aparecen. */
  @Post('emails')
  @HttpCode(200)
  async emails(@Body() dto: MerchantUserIdsDto): Promise<Record<string, string>> {
    return Object.fromEntries(await this.identity.merchantUserEmails(dto.ids));
  }
}
