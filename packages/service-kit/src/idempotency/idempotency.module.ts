import { type DynamicModule, Module } from '@nestjs/common';
import { type IdempotencyTable } from '../db/tables.js';
import { IDEMPOTENCY_TABLE, IdempotencyService } from './idempotency.service.js';

/**
 * Idempotency-Key de los POST que crean pagos, reembolsos, canjes o campañas (ADR-015), con la tabla
 * del esquema del servicio (`idempotencyKeysTable`, MIGRACION §3.4).
 */
@Module({})
export class IdempotencyModule {
  static forRoot(table: IdempotencyTable): DynamicModule {
    return {
      module: IdempotencyModule,
      providers: [IdempotencyService, { provide: IDEMPOTENCY_TABLE, useValue: table }],
      exports: [IdempotencyService],
    };
  }
}
