import { type DynamicModule, Module } from '@nestjs/common';
import { idempotencyKeys, type IdempotencyTable } from '../db/platform.js';
import { IDEMPOTENCY_TABLE, IdempotencyService } from './idempotency.service.js';

/**
 * Idempotency-Key de los POST que crean pagos, reembolsos, canjes o campañas (ADR-015). Sin
 * `forRoot`, la tabla de `platform`; con `forRoot(tabla)`, la del esquema del servicio (MIGRACION §3.4).
 */
@Module({
  providers: [IdempotencyService, { provide: IDEMPOTENCY_TABLE, useValue: idempotencyKeys }],
  exports: [IdempotencyService],
})
export class IdempotencyModule {
  static forRoot(table: IdempotencyTable = idempotencyKeys): DynamicModule {
    return {
      module: IdempotencyModule,
      providers: [IdempotencyService, { provide: IDEMPOTENCY_TABLE, useValue: table }],
      exports: [IdempotencyService],
    };
  }
}
