import type { Provider } from '@nestjs/common';
import { InternalHttpClient } from '@comercechat/service-kit';
import { ENV, type Env } from '@comercechat/service-kit/config';
import {
  MERCHANT_SESSION_VERIFIER,
  type MerchantPrincipal,
  type MerchantSessionVerifier,
} from './merchant.js';
import { USER_SESSION_VERIFIER, type UserSessionVerifier } from './user.js';

/**
 * `MerchantSessionVerifier` por HTTP: pregunta a identity (`POST /v1/internal/sessions/merchant`).
 * Lo usan los servicios separados de la API; si identity no responde, la petición falla con 503
 * (nunca se da por buena una sesión sin comprobarla).
 */
export class HttpMerchantSessionVerifier implements MerchantSessionVerifier {
  constructor(private readonly identity: InternalHttpClient) {}

  async verifyMerchantToken(token: string): Promise<MerchantPrincipal | null> {
    const { principal } = await this.identity.post<{ principal: MerchantPrincipal | null }>(
      '/v1/internal/sessions/merchant',
      { token },
    );
    return principal;
  }
}

/**
 * `UserSessionVerifier` por HTTP: pregunta a identity (`POST /v1/internal/sessions/user`) con los
 * mismos criterios que en proceso (firma, revocación y estado de la cuenta). Sin token no llama.
 */
export class HttpUserSessionVerifier implements UserSessionVerifier {
  constructor(private readonly identity: InternalHttpClient) {}

  async verifyUserToken(token: string | undefined): Promise<string | null> {
    if (!token) return null;
    const { userId } = await this.identity.post<{ userId: string | null }>(
      '/v1/internal/sessions/user',
      { token },
    );
    return userId;
  }
}

/** Lo que necesitan estos proveedores: el servicio debe declarar `internalUrls(['IDENTITY_INTERNAL_URL'])`. */
type IdentityEnv = Pick<Env, 'INTERNAL_SERVICE_SECRET'> & { IDENTITY_INTERNAL_URL: string };

const identityClient = (env: IdentityEnv) =>
  new InternalHttpClient('identity', env.IDENTITY_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET);

/** Sesiones del panel validadas en identity (`IDENTITY_INTERNAL_URL`): para los `providers`. */
export const httpMerchantSessionVerifier: Provider = {
  provide: MERCHANT_SESSION_VERIFIER,
  inject: [ENV],
  useFactory: (env: IdentityEnv) => new HttpMerchantSessionVerifier(identityClient(env)),
};

/** Sesiones del comensal validadas en identity (`IDENTITY_INTERNAL_URL`): para los `providers`. */
export const httpUserSessionVerifier: Provider = {
  provide: USER_SESSION_VERIFIER,
  inject: [ENV],
  useFactory: (env: IdentityEnv) => new HttpUserSessionVerifier(identityClient(env)),
};
