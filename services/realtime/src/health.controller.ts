import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { REDIS } from '@comercechat/service-kit';
import type { Response } from 'express';
import type { Redis } from 'ioredis';

/** Estado del servicio. Sin base de datos: solo depende de Redis (pub/sub de los avisos). */
@ApiTags('health')
@Controller('health')
export class RealtimeHealthController {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  @Get()
  @ApiOperation({ summary: 'Estado del servicio realtime y de Redis' })
  async check(@Res({ passthrough: true }) res: Response) {
    const redis = await this.redis.ping().then(
      () => 'ok' as const,
      () => 'down' as const,
    );
    if (redis !== 'ok') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: redis === 'ok' ? 'ok' : 'degraded', redis };
  }
}
