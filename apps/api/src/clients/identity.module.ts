import { Global, HttpStatus, Inject, Injectable, Module } from '@nestjs/common';
import {
  HttpMerchantSessionVerifier,
  HttpUserSessionVerifier,
  MERCHANT_SESSION_VERIFIER,
  USER_SESSION_VERIFIER,
} from '@comercechat/auth-client';
import type { MerchantLoginResult, MerchantUserRole } from '@comercechat/shared-types';
import { AppError, InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

/** Cliente de las rutas /v1/internal/* de identity (MS F5: servicio aparte). */
export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');

export interface MerchantUserInfo {
  id: string;
  merchantId: string;
  email: string;
  role: MerchantUserRole;
  mfaEnabled: boolean;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const emailTaken = () =>
  new AppError('EMAIL_TAKEN', HttpStatus.CONFLICT, 'Ya hay una cuenta con ese email');

/** Usuarios del comercio en identity (`/v1/internal/merchant-users/*`), para merchant-venues. */
@Injectable()
export class IdentityClient {
  constructor(@Inject(IDENTITY_CLIENT) private readonly identity: InternalHttpClient) {}

  merchantUser(id: string): Promise<MerchantUserInfo | null> {
    return this.identity
      .get<MerchantUserInfo>(`/v1/internal/merchant-users/${id}`)
      .catch((err: unknown) => {
        if (err instanceof AppError && err.getStatus() === 404) return null;
        throw err;
      });
  }

  async isMerchantEmailTaken(email: string): Promise<boolean> {
    const { taken } = await this.identity.post<{ taken: boolean }>(
      '/v1/internal/merchant-users/email-taken',
      { email },
    );
    return taken;
  }

  /** Segundo paso del registro (FR-MER-01): el OWNER con el id ya auditado. EMAIL_TAKEN si choca. */
  createMerchantOwner(input: {
    id: string;
    merchantId: string;
    email: string;
    password: string;
  }): Promise<MerchantLoginResult> {
    return this.identity.post('/v1/internal/merchant-users/owner', input);
  }
}

/**
 * Sesiones del panel y del comensal validadas en identity por HTTP (MS F5), y su directorio de
 * usuarios del comercio. Global: lo usan los guards de @comercechat/auth-client en toda la API.
 */
@Global()
@Module({
  providers: [
    {
      provide: IDENTITY_CLIENT,
      inject: [ENV],
      useFactory: (env: Env) =>
        new InternalHttpClient('identity', env.IDENTITY_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
    },
    {
      provide: MERCHANT_SESSION_VERIFIER,
      inject: [IDENTITY_CLIENT],
      useFactory: (c: InternalHttpClient) => new HttpMerchantSessionVerifier(c),
    },
    {
      provide: USER_SESSION_VERIFIER,
      inject: [IDENTITY_CLIENT],
      useFactory: (c: InternalHttpClient) => new HttpUserSessionVerifier(c),
    },
    IdentityClient,
  ],
  exports: [MERCHANT_SESSION_VERIFIER, USER_SESSION_VERIFIER, IdentityClient],
})
export class IdentityClientModule {}
