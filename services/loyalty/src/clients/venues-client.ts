import { Inject, Injectable } from '@nestjs/common';
import { InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

export const VENUES_CLIENT = Symbol('VENUES_CLIENT');

export const venuesClientProvider = {
  provide: VENUES_CLIENT,
  inject: [ENV],
  useFactory: (env: Env) =>
    new InternalHttpClient('merchant-venues', env.VENUES_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
};

/** Lo que loyalty necesita de merchant-venues (/v1/internal/venues/*). */
@Injectable()
export class VenuesClient {
  constructor(@Inject(VENUES_CLIENT) private readonly venues: InternalHttpClient) {}

  /** Nombre comercial de cada comercio pedido (los que no existen no aparecen). */
  async merchantNames(merchantIds: Iterable<string>): Promise<Map<string, string>> {
    const ids = [...new Set(merchantIds)];
    if (ids.length === 0) return new Map();
    const names = await this.venues.post<Record<string, string>>(
      '/v1/internal/venues/merchant-names',
      { ids },
    );
    return new Map(Object.entries(names));
  }
}
