// Rutas internas entre table-payments y loyalty (MIGRACION §3.3, MS F6).

/**
 * Pago que table-payments acaba de asignar a un comensal al reclamar sus puntos
 * (`POST /v1/internal/payments/:id/claim`, FR-USR-02).
 */
export interface ClaimedPayment {
  id: string;
  merchantId: string;
  locationId: string;
  tableId: string | null;
  userId: string;
  /** Lo que cubre el pago, incluida la parte pagada con cupón. */
  amountCents: number;
  discountCents: number;
  tipCents: number;
  platformFeeCents: number;
  currency: string;
  /** ISO 8601. */
  capturedAt: string;
}

/** Cuerpo de `POST /v1/internal/payments/:id/claim`. */
export interface ClaimPaymentRequest {
  userId: string;
  /** Token de estado del pago (ADR-021): prueba que quien reclama tiene el justificante. */
  statusToken: string;
}

/** Cuerpo de `POST /v1/internal/loyalty/receipt-points`. */
export interface ReceiptPointsRequest {
  paymentId: string;
  merchantId: string;
  /** Lo que paga el comensal sin propina ni la parte del cupón. */
  chargedCents: number;
}

/**
 * Puntos de un pago para su justificante (FR-LOY-02): los ya apuntados o los que generará.
 * `points` es `null` si el comercio no tiene programa activo.
 */
export interface ReceiptPointsResponse {
  points: { points: number; earned: boolean } | null;
}
