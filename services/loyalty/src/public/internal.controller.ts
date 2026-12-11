import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { ReceiptPointsResponse } from '@comercechat/contracts';
import { InternalAuthGuard } from '@comercechat/service-kit';
import { IsInt, IsUUID, Min } from 'class-validator';
import { LoyaltyDirectory } from './loyalty-directory.js';

class ReceiptPointsDto {
  @IsUUID() paymentId: string;
  @IsUUID() merchantId: string;
  @IsInt() @Min(0) chargedCents: number;
}

/** LoyaltyDirectory por HTTP para otros servicios (MIGRACION §3.3). */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/loyalty')
export class LoyaltyInternalController {
  constructor(private readonly loyalty: LoyaltyDirectory) {}

  /** Puntos de un pago para su justificante (table-payments, FR-LOY-02). */
  @Post('receipt-points')
  @HttpCode(200)
  async receiptPoints(@Body() dto: ReceiptPointsDto): Promise<ReceiptPointsResponse> {
    return { points: await this.loyalty.receiptPoints(dto) };
  }
}
