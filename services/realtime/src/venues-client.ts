import { Inject, Injectable } from '@nestjs/common';
import type { LocationInfo } from '@comercechat/contracts';
import type { QrResolution } from '@comercechat/shared-types';
import { InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from './config/env.js';

/** Cliente de las rutas /v1/internal/venues/* de merchant-venues (MS F5: servicio aparte). */
export const VENUES_CLIENT = Symbol('VENUES_CLIENT');

export const venuesClientProvider = {
  provide: VENUES_CLIENT,
  inject: [ENV],
  useFactory: (env: Env) =>
    new InternalHttpClient('merchant-venues', env.VENUES_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
};

/** QR y locales de merchant-venues (/v1/internal/venues/*). */
@Injectable()
export class VenuesClient {
  constructor(@Inject(VENUES_CLIENT) private readonly api: InternalHttpClient) {}

  /**
   * Resuelve un QR público con los mismos errores que `GET /v1/qr/:code` (QR_INVALID, MERCHANT_UNAVAILABLE…):
   * llegan como `AppError` con su código. merchant-venues lo cachea 30 s (ADR-025).
   */
  resolveQr(code: string): Promise<QrResolution> {
    return this.api.get(`/v1/internal/venues/qr/${encodeURIComponent(code)}`);
  }

  locationsOf(merchantId: string): Promise<LocationInfo[]> {
    return this.api.get(`/v1/internal/venues/merchants/${merchantId}/locations`);
  }
}
