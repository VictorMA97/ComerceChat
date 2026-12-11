import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { MerchantLoginResult, MerchantUserRole } from '@comercechat/shared-types';
import { AppError, InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

/** Cliente de las rutas /v1/internal/* de identity (MS F5: servicio aparte). */
export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');

export const identityClientProvider = {
  provide: IDENTITY_CLIENT,
  inject: [ENV],
  useFactory: (env: Env) =>
    new InternalHttpClient('identity', env.IDENTITY_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
};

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

/** Usuarios del comercio en identity (`/v1/internal/merchant-users/*`). */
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
