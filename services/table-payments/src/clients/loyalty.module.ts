import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import type { ReceiptPointsRequest, ReceiptPointsResponse } from '@comercechat/contracts';
import { InternalHttpClient, safeErrorForLog } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

/** Cliente de las rutas /v1/internal/loyalty/* de loyalty (MS F6: servicio aparte). */
export const LOYALTY_CLIENT = Symbol('LOYALTY_CLIENT');

/** Lo que table-payments necesita de loyalty. */
@Injectable()
export class LoyaltyClient {
  private readonly logger = new Logger(LoyaltyClient.name);

  constructor(@Inject(LOYALTY_CLIENT) private readonly loyalty: InternalHttpClient) {}

  /**
   * Puntos de un pago para su justificante (FR-LOY-02). `null` si el comercio no tiene programa
   * activo o si loyalty no responde: el justificante se muestra igualmente, sin el bloque de puntos.
   */
  async receiptPoints(p: ReceiptPointsRequest): Promise<ReceiptPointsResponse['points']> {
    try {
      const res = await this.loyalty.post<ReceiptPointsResponse>(
        '/v1/internal/loyalty/receipt-points',
        p,
      );
      return res.points;
    } catch (err) {
      this.logger.warn(`Puntos del pago ${p.paymentId} no disponibles: ${safeErrorForLog(err)}`);
      return null;
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: LOYALTY_CLIENT,
      inject: [ENV],
      useFactory: (env: Env) =>
        new InternalHttpClient('loyalty', env.LOYALTY_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
    },
    LoyaltyClient,
  ],
  exports: [LoyaltyClient],
})
export class LoyaltyClientModule {}
