import { Global, Module } from '@nestjs/common';
import {
  httpMerchantSessionVerifier,
  httpUserSessionVerifier,
  MERCHANT_SESSION_VERIFIER,
  USER_SESSION_VERIFIER,
} from '@comercechat/auth-client';

/**
 * Sesiones del panel y del comensal validadas en identity por HTTP (MS F5). Global: lo usan los
 * guards de @comercechat/auth-client en toda la API.
 */
@Global()
@Module({
  providers: [httpMerchantSessionVerifier, httpUserSessionVerifier],
  exports: [MERCHANT_SESSION_VERIFIER, USER_SESSION_VERIFIER],
})
export class IdentityClientModule {}
