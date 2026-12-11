import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { MerchantPrincipal } from '@comercechat/auth-client';
import type { MerchantLoginResult } from '@comercechat/shared-types';
import { AppError, InternalAuthGuard } from '@comercechat/service-kit';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IdentityDirectory, type MerchantUserInfo } from '../public/identity-directory.js';
import { UserTokens } from '../users/user-auth.js';
import { AuthService } from './auth.service.js';

class VerifySessionDto {
  @IsString() @MaxLength(4096) token: string;
}

class MerchantUserIdsDto {
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids: string[];
}

class EmailDto {
  @IsEmail() @MaxLength(200) email: string;
}

class CreateOwnerDto {
  @IsUUID() id: string;
  @IsUUID() merchantId: string;
  @IsEmail() @MaxLength(200) email: string;
  @IsString() @MinLength(8) @MaxLength(200) password: string;
}

/**
 * Validación de sesiones para otros servicios (HttpMerchantSessionVerifier y
 * HttpUserSessionVerifier de @comercechat/auth-client, MIGRACION §3.3). Mismos criterios que en
 * proceso: rol, estado y doble factor del comercio, y firma, revocación y estado del comensal,
 * leídos al momento.
 */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/sessions')
export class IdentityInternalController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UserTokens,
  ) {}

  @Post('merchant')
  @HttpCode(200)
  async merchant(@Body() dto: VerifySessionDto): Promise<{ principal: MerchantPrincipal | null }> {
    return { principal: await this.auth.verifyMerchantToken(dto.token) };
  }

  @Post('user')
  @HttpCode(200)
  async user(@Body() dto: VerifySessionDto): Promise<{ userId: string | null }> {
    return { userId: await this.users.verifyUserToken(dto.token) };
  }
}

/** IdentityDirectory por HTTP para otros servicios (merchant-venues, audit). */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/merchant-users')
export class MerchantUsersInternalController {
  constructor(private readonly identity: IdentityDirectory) {}

  /** Email de cada usuario pedido; los que no existen no aparecen (registro de actividad). */
  @Post('emails')
  @HttpCode(200)
  async emails(@Body() dto: MerchantUserIdsDto): Promise<Record<string, string>> {
    return Object.fromEntries(await this.identity.merchantUserEmails(dto.ids));
  }

  @Post('email-taken')
  @HttpCode(200)
  async emailTaken(@Body() dto: EmailDto): Promise<{ taken: boolean }> {
    return { taken: await this.identity.isMerchantEmailTaken(dto.email) };
  }

  /** Segundo paso del registro de un comercio (FR-MER-01): su OWNER con el id ya auditado. */
  @Post('owner')
  @HttpCode(200)
  createOwner(@Body() dto: CreateOwnerDto): Promise<MerchantLoginResult> {
    return this.identity.createMerchantOwner(dto);
  }

  @Get(':id')
  async merchantUser(@Param('id', new ParseUUIDPipe()) id: string): Promise<MerchantUserInfo> {
    const u = await this.identity.merchantUser(id);
    if (!u) {
      throw new AppError('MERCHANT_USER_NOT_FOUND', HttpStatus.NOT_FOUND, 'Usuario no encontrado');
    }
    return u;
  }
}
