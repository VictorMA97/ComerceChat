import { Global, Inject, Injectable, Module } from '@nestjs/common';
import type {
  LocationInfo,
  MerchantInfo,
  TableInfo,
  TablePlace,
  TipConfig,
} from '@comercechat/contracts';
import type { QrResolution } from '@comercechat/shared-types';
import { AppError, InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

export type { LocationInfo, MerchantInfo, TableInfo, TablePlace, TipConfig };

/** Cliente de las rutas /v1/internal/venues/* de merchant-venues (MS F5: servicio aparte). */
export const VENUES_CLIENT = Symbol('VENUES_CLIENT');

/** null si merchant-venues responde 404 (no existe); cualquier otro fallo se propaga. */
const orNull = <T>(p: Promise<T>): Promise<T | null> =>
  p.catch((err: unknown) => {
    if (err instanceof AppError && err.getStatus() === 404) return null;
    throw err;
  });

/**
 * Comercios, locales, mesas y QR estáticos de merchant-venues, por HTTP. Mismas firmas que tenía su
 * `VenuesDirectory` en proceso: devuelve datos planos y los errores de QR (`QR_INVALID`…) tal cual.
 */
@Injectable()
export class VenuesClient {
  constructor(@Inject(VENUES_CLIENT) private readonly venues: InternalHttpClient) {}

  /** QR estático de mesa con la identidad verificada del comercio (cache de 30 s, ADR-025). */
  resolveQr(shortCode: string): Promise<QrResolution> {
    return this.venues.get(`/v1/internal/venues/qr/${encodeURIComponent(shortCode)}`);
  }

  merchant(merchantId: string): Promise<MerchantInfo | null> {
    return orNull(this.venues.get(`/v1/internal/venues/merchants/${merchantId}`));
  }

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

  location(locationId: string): Promise<LocationInfo | null> {
    return orNull(this.venues.get(`/v1/internal/venues/locations/${locationId}`));
  }

  /** Locales de un comercio, por nombre. */
  locationsOf(merchantId: string): Promise<LocationInfo[]> {
    return this.venues.get(`/v1/internal/venues/merchants/${merchantId}/locations`);
  }

  tablesOf(locationId: string): Promise<TableInfo[]> {
    return this.venues.get(`/v1/internal/venues/locations/${locationId}/tables`);
  }

  tablePlace(tableId: string): Promise<TablePlace | null> {
    return orNull(this.venues.get(`/v1/internal/venues/tables/${tableId}/place`));
  }
}

@Global()
@Module({
  providers: [
    {
      provide: VENUES_CLIENT,
      inject: [ENV],
      useFactory: (env: Env) =>
        new InternalHttpClient(
          'merchant-venues',
          env.VENUES_INTERNAL_URL,
          env.INTERNAL_SERVICE_SECRET,
        ),
    },
    VenuesClient,
  ],
  exports: [VenuesClient],
})
export class VenuesClientModule {}
