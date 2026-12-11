import { Inject, Injectable } from '@nestjs/common';
import { InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from './config/env.js';

/** Cliente de las rutas /v1/internal/* de identity (MS F5: servicio aparte). */
export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');

export const identityClientProvider = {
  provide: IDENTITY_CLIENT,
  inject: [ENV],
  useFactory: (env: Env) =>
    new InternalHttpClient('identity', env.IDENTITY_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
};

@Injectable()
export class IdentityClient {
  constructor(@Inject(IDENTITY_CLIENT) private readonly identity: InternalHttpClient) {}

  /** Email de cada usuario de comercio pedido (los que no existen no aparecen). */
  async merchantUserEmails(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const emails = await this.identity.post<Record<string, string>>(
      '/v1/internal/merchant-users/emails',
      { ids },
    );
    return new Map(Object.entries(emails));
  }
}
