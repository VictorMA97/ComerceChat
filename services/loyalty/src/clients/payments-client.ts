import { Inject, Injectable } from '@nestjs/common';
import type { ClaimedPayment, ClaimPaymentRequest, CouponIssuedV1 } from '@comercechat/contracts';
import { InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '../config/env.js';

export const PAYMENTS_CLIENT = Symbol('PAYMENTS_CLIENT');

export const paymentsClientProvider = {
  provide: PAYMENTS_CLIENT,
  inject: [ENV],
  useFactory: (env: Env) =>
    new InternalHttpClient(
      'table-payments',
      env.PAYMENTS_INTERNAL_URL,
      env.INTERNAL_SERVICE_SECRET,
    ),
};

/** Lo que loyalty necesita de table-payments (MIGRACION §3.3). */
@Injectable()
export class PaymentsClient {
  constructor(@Inject(PAYMENTS_CLIENT) private readonly payments: InternalHttpClient) {}

  /**
   * Asigna un pago hecho sin cuenta al comensal (FR-USR-02). table-payments comprueba el token, el
   * estado, el dueño y el plazo de 24 h, y responde con los errores de siempre (`CLAIM_*`,
   * `PAYMENT_NOT_FOUND`), que llegan al comensal tal cual. Repetirlo con el mismo usuario devuelve el
   * mismo pago, para poder reintentar el apunte.
   */
  claim(paymentId: string, body: ClaimPaymentRequest): Promise<ClaimedPayment> {
    return this.payments.post(`/v1/internal/payments/${paymentId}/claim`, body);
  }

  /**
   * Entrega directa del cupón recién emitido (vía rápida tras el commit). Idempotente por id: si
   * después llega `CouponIssued.v1`, no hace nada; si esta llamada falla, el evento lo entrega.
   */
  async materializeCoupon(c: CouponIssuedV1): Promise<void> {
    await this.payments.post('/v1/internal/coupons', c);
  }
}
