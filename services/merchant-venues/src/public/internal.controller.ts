import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';
import { ApiExcludeController } from '@nestjs/swagger';
import type { LocationInfo, MerchantInfo, TableInfo, TablePlace } from '@comercechat/contracts';
import type { QrResolution } from '@comercechat/shared-types';
import { AppError, InternalAuthGuard } from '@comercechat/service-kit';
import { VenuesDirectory } from './venues-directory.js';

class MerchantIdsDto {
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids: string[];
}

/** VenuesDirectory por HTTP para otros servicios (MIGRACION §3.3). */
@ApiExcludeController()
@UseGuards(InternalAuthGuard)
@Controller('internal/venues')
export class VenuesInternalController {
  constructor(private readonly venues: VenuesDirectory) {}

  /** Resuelve un QR público con los mismos errores que `GET /v1/qr/:code` (realtime). */
  @Get('qr/:code')
  resolveQr(@Param('code') code: string): Promise<QrResolution> {
    return this.venues.resolveQr(code);
  }

  /** Nombre comercial de cada comercio pedido; los que no existen no aparecen (identity). */
  @Post('merchant-names')
  @HttpCode(200)
  async merchantNames(@Body() dto: MerchantIdsDto): Promise<Record<string, string>> {
    return Object.fromEntries(await this.venues.merchantNames(dto.ids));
  }

  @Get('merchants/:merchantId')
  async merchant(@Param('merchantId', new ParseUUIDPipe()) id: string): Promise<MerchantInfo> {
    const m = await this.venues.merchant(id);
    if (!m)
      throw new AppError('MERCHANT_NOT_FOUND', HttpStatus.NOT_FOUND, 'Comercio no encontrado');
    return m;
  }

  @Get('merchants/:merchantId/locations')
  locationsOf(@Param('merchantId', new ParseUUIDPipe()) id: string): Promise<LocationInfo[]> {
    return this.venues.locationsOf(id);
  }

  @Get('locations/:locationId')
  async location(@Param('locationId', new ParseUUIDPipe()) id: string): Promise<LocationInfo> {
    const l = await this.venues.location(id);
    if (!l) throw new AppError('LOCATION_NOT_FOUND', HttpStatus.NOT_FOUND, 'Local no encontrado');
    return l;
  }

  @Get('locations/:locationId/tables')
  tablesOf(@Param('locationId', new ParseUUIDPipe()) id: string): Promise<TableInfo[]> {
    return this.venues.tablesOf(id);
  }

  @Get('tables/:tableId/place')
  async tablePlace(@Param('tableId', new ParseUUIDPipe()) id: string): Promise<TablePlace> {
    const p = await this.venues.tablePlace(id);
    if (!p) throw new AppError('TABLE_NOT_FOUND', HttpStatus.NOT_FOUND, 'Mesa no encontrada');
    return p;
  }
}
