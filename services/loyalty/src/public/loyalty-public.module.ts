import { Module } from '@nestjs/common';
import { LoyaltyInternalController } from './internal.controller.js';
import { LoyaltyDirectory } from './loyalty-directory.js';

/** Rutas internas de loyalty (`/v1/internal/loyalty/*`). */
@Module({ controllers: [LoyaltyInternalController], providers: [LoyaltyDirectory] })
export class LoyaltyPublicModule {}
