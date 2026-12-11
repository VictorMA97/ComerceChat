import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { DynamicQrView } from '@comercechat/shared-types';
import type { ClaimedPayment } from '@comercechat/contracts';
import { InternalAuthGuard } from '@comercechat/service-kit';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Min,
} from 'class-validator';
import { PaymentsDirectory } from './payments-directory.js';

class TablesDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) tableIds: string[];
}

class ClaimDto {
  @IsUUID() userId: string;
  @IsString() @Length(10, 64) statusToken: string;
}

/** `CouponIssued.v1` (packages/contracts): el cupón que loyalty acaba de emitir. */
class CouponDto {
  @IsUUID() couponId: string;
  @IsString() @Length(1, 40) code: string;
  @IsUUID() merchantId: string;
  @IsUUID() userId: string;
  @IsString() @Length(1, 120) title: string;
  @IsInt() @Min(0) discountCents: number;
  @IsInt() @Min(0) minSpendCents: number;
  @IsDateString() validFrom: string;
  @IsDateString() validTo: string;
}

/** PaymentsDirectory por HTTP para otros servicios (MIGRACION §3.3). */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal')
export class PaymentsInternalController {
  constructor(private readonly payments: PaymentsDirectory) {}

  /** Último QR de cobro de cada mesa (simulador de caja, ADR-023). */
  @Post('payments/payment-qrs')
  @HttpCode(200)
  async paymentQrs(@Body() dto: TablesDto): Promise<Record<string, DynamicQrView>> {
    return Object.fromEntries(await this.payments.paymentQrsForTables(dto.tableIds));
  }

  /** Asigna un pago sin cuenta al comensal que reclama sus puntos (loyalty, FR-USR-02). */
  @Post('payments/:id/claim')
  @HttpCode(200)
  async claim(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ClaimDto,
  ): Promise<ClaimedPayment> {
    const p = await this.payments.claimForUser(id, dto.userId, dto.statusToken);
    return { ...p, userId: dto.userId, capturedAt: p.capturedAt.toISOString() };
  }

  /** Entrega directa del cupón que loyalty acaba de emitir (idempotente por id). */
  @Post('coupons')
  @HttpCode(204)
  async coupon(@Body() dto: CouponDto): Promise<void> {
    await this.payments.materializeCoupon(dto);
  }
}
