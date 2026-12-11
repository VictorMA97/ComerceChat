// Pruebas de sistema (MIGRACION §5, MS F6): los criterios de dinero de SPEC §3.3 contra el gateway
// (:4000), con todos los servicios arrancados como en `pnpm dev`. Solo usan rutas públicas, como las
// llamarían las apps Next: el secreto de proxy y una IP de cliente por comensal (ADR-021), para que
// los límites por IP traten cada petición como la de un comensal distinto.
//
// Datos: los del seed (global-setup). Comercio «La Tasca de Ana» (programa de puntos y promoción
// «Vuelve y te invitamos»), cuentas nuevas en sus mesas 4–6 abiertas con el TPV simulado, y el
// número de demo como comensal (lo da de alta recorrido-completo.spec.ts, que va antes).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type APIRequestContext, type APIResponse, expect, request, test } from '@playwright/test';
import { totp } from '../../services/identity/src/auth/totp.js';
import {
  FAKE_PSP_SIGNATURE_HEADER,
  signFakePspPayload,
} from '../../packages/contracts/src/fake-psp-signature.js';

const GATEWAY = 'http://localhost:4000';
const POC_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
const DEMO_PHONE = '+34600000000';
const MERCHANT = 'La Tasca de Ana';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const envLocal = readFileSync(join(root, '.env.local'), 'utf8');
const envVar = (key: string) => {
  const value = new RegExp(`^${key}=(.*)$`, 'm').exec(envLocal)?.[1]?.trim();
  if (!value) throw new Error(`Falta ${key} en .env.local (pnpm poc:keys)`);
  return value;
};
const PROXY_SECRET = envVar('INTERNAL_PROXY_SECRET');
const WEBHOOK_SECRET = envVar('FAKE_PSP_WEBHOOK_SECRET');

const run = Date.now().toString(36);
let ipSeq = 0;
/** Cabeceras de una app Next que reenvía la petición de un comensal con su propia IP (ADR-021). */
const fromClient = (token?: string): Record<string, string> => {
  ipSeq += 1;
  return {
    'x-cc-proxy-auth': PROXY_SECRET,
    'x-cc-client-ip': `10.77.${Math.floor(ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
};

async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 20_000) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() - start > timeoutMs)
      throw new Error(`Tiempo agotado; último valor: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

const json = async (res: APIResponse) => (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Table {
  id: string;
  label: string;
  code: string;
}

test.describe.serial('Sistema: criterios de dinero contra el gateway (SPEC §3.3)', () => {
  let api: APIRequestContext;
  let merchantToken: string;
  let userToken: string;
  let tables: Table[];
  let menu: { id: string; name: string; priceCents: number }[];

  const merchant = (path: string, method: 'get' | 'post' = 'get', data?: object) =>
    api[method](path, { headers: { authorization: `Bearer ${merchantToken}` }, data });
  const table = (label: string) => tables.find((t) => t.label === label)!;
  const posTable = async (tableId: string) => {
    const [state] = (await (await merchant('/v1/merchant/fake-pos')).json()) as {
      tables: { tableId: string; bill: Record<string, any> | null }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    }[];
    return state!.tables.find((t) => t.tableId === tableId)!;
  };
  /** Abre la cuenta de una mesa en el TPV simulado, como lo haría el camarero. */
  const openBill = async (tableId: string, items: [string, number][]) => {
    for (const [name, qty] of items) {
      const item = menu.find((m) => m.name === name);
      expect(item, `plato ${name} en la carta`).toBeTruthy();
      const res = await merchant(`/v1/merchant/fake-pos/tables/${tableId}/items`, 'post', {
        menuItemId: item!.id,
        qty,
      });
      expect(res.status()).toBe(201);
    }
  };
  const pay = (body: object, key: string, token?: string) =>
    api.post('/v1/payment-sessions', {
      headers: { ...fromClient(token), 'idempotency-key': key },
      data: body,
    });
  const complete = (checkoutUrl: string) =>
    api.post(`/v1/fake-psp/sessions/${checkoutUrl.split('/').pop()}/complete`, {
      data: { outcome: 'succeed' },
    });
  const bill = async (code: string) => json(await api.get(`/v1/qr/${code}/bill`));
  const balance = async () => {
    const accounts = (await (
      await api.get('/v1/me/loyalty', { headers: fromClient(userToken) })
    ).json()) as { merchant: { brandName: string }; balance: number }[];
    return accounts.find((a) => a.merchant.brandName === MERCHANT)?.balance ?? 0;
  };
  const coupons = async () =>
    (
      (await (await api.get('/v1/me/coupons', { headers: fromClient(userToken) })).json()) as {
        id: string;
        title: string;
        merchant: { brandName: string };
      }[]
    ).filter((c) => c.merchant.brandName === MERCHANT);

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: GATEWAY });

    // Panel: OWNER con doble factor (ADR-025). Un solo login: el mismo código TOTP no vale dos veces.
    const login = await json(
      await api.post('/v1/merchant/auth/login', {
        data: { email: 'owner@tascadeana.test', password: 'poc1234' },
      }),
    );
    expect(login.step).toBe('MFA_REQUIRED');
    const verify = await api.post('/v1/merchant/auth/mfa/verify', {
      data: { mfaToken: login.mfaToken, code: totp(POC_TOTP_SECRET) },
    });
    expect(verify.status()).toBe(200);
    merchantToken = (await json(verify)).accessToken;

    const [location] = (await (await merchant('/v1/merchant/locations')).json()) as {
      tables: { id: string; label: string; qr: { shortCode: string } | null }[];
    }[];
    tables = location!.tables.map((t) => ({ id: t.id, label: t.label, code: t.qr!.shortCode }));
    const [pos] = (await (await merchant('/v1/merchant/fake-pos')).json()) as {
      menu: typeof menu;
    }[];
    menu = pos!.menu;

    // Comensal: el número de demo (código fijo 000000 fuera de producción).
    expect((await api.post('/v1/auth/otp/start', { data: { phone: DEMO_PHONE } })).status()).toBe(
      200,
    );
    let session = await api.post('/v1/auth/otp/verify', {
      data: { phone: DEMO_PHONE, code: '000000' },
    });
    if ((await json(session)).code === 'TERMS_REQUIRED') {
      // Si se ejecuta sin recorrido-completo, el número aún no tiene cuenta.
      session = await api.post('/v1/auth/otp/verify', {
        data: { phone: DEMO_PHONE, code: '000000', consents: { terms: true, marketing: false } },
      });
    }
    expect(session.status()).toBe(200);
    userToken = (await json(session)).accessToken;
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  test('criterio 2: 4 pagadores a la vez en la misma mesa, nadie paga dos veces el mismo plato', async () => {
    const t = table('Mesa 4');
    await openBill(t.id, [
      ['Caña', 2],
      ['Patatas bravas', 1],
      ['Croquetas de jamón (6 uds.)', 1],
      ['Tarta de queso', 1],
    ]);
    const { bill: b } = await bill(t.code);
    const line = (name: string) =>
      b.lines.find((l: { name: string }) => l.name === name).lineId as string;

    // Dos comensales quieren las mismas bravas a la vez; los otros dos, platos distintos.
    const wants = [
      [
        { lineId: line('Patatas bravas'), units: 1 },
        { lineId: line('Caña'), units: 1 },
      ],
      [
        { lineId: line('Patatas bravas'), units: 1 },
        { lineId: line('Caña'), units: 1 },
      ],
      [{ lineId: line('Croquetas de jamón (6 uds.)'), units: 1 }],
      [{ lineId: line('Tarta de queso'), units: 1 }],
    ];
    const results = await Promise.all(
      wants.map((items, i) =>
        pay(
          {
            qrCode: t.code,
            split: { mode: 'ITEMS', items },
            tip: { kind: 'percent', value: 10 },
            guestSessionId: `sys-items-${run}-${i}`,
          },
          `sys-items-${run}-${i}`,
        ),
      ),
    );
    const ok = results.filter((r) => r.status() === 201);
    const rejected = results.filter((r) => r.status() !== 201);
    expect(ok).toHaveLength(3);
    expect(await Promise.all(rejected.map(async (r) => (await json(r)).code))).toEqual([
      'ITEMS_UNAVAILABLE',
    ]);

    // El que perdió las bravas paga la otra caña y nada más.
    const retry = await pay(
      {
        qrCode: t.code,
        split: { mode: 'ITEMS', items: [{ lineId: line('Caña'), units: 1 }] },
        tip: { kind: 'amount', cents: 0 },
        guestSessionId: `sys-items-${run}-retry`,
      },
      `sys-items-${run}-retry`,
    );
    expect(retry.status()).toBe(201);
    expect((await bill(t.code)).bill).toMatchObject({ availableCents: 0 });

    // Pagan los 4 a la vez: la caja recibe 4 pagos que suman la cuenta y la cierra.
    const sessions = await Promise.all([...ok, retry].map(json));
    await Promise.all(sessions.map((s) => complete(s.checkoutUrl)));
    const closed = await until(
      () => posTable(t.id),
      (p) => p.bill?.status === 'CLOSED',
    );
    expect(closed.bill!.payments).toHaveLength(4);
    expect(
      closed.bill!.payments.reduce(
        (sum: number, p: { amountCents: number }) => sum + p.amountCents,
        0,
      ),
    ).toBe(closed.bill!.totalCents);
  });

  test('criterio 3: un webhook repetido 10 veces da un solo cobro y una sola entrada de puntos', async () => {
    const t = table('Mesa 5');
    await openBill(t.id, [['Secreto ibérico', 2]]);
    const before = await balance();

    const res = await pay(
      { qrCode: t.code, tip: { kind: 'amount', cents: 0 } },
      `sys-webhook-${run}`,
      userToken,
    );
    expect(res.status()).toBe(201);
    const session = await json(res);
    const charged = session.amountCents - session.discountCents + session.tipCents;
    const points = Math.floor((session.amountCents - session.discountCents) / 100);

    // El mismo evento firmado llega 10 veces a la vez por el gateway (ADR-015).
    const body = JSON.stringify({
      id: `evt_sys_${run}`,
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: {
        session_id: session.checkoutUrl.split('/').pop(),
        amount: charged,
        charge_id: `fch_sys_${run}`,
        method: 'CARD',
        card_last4: '4242',
        psp_fee: 46,
      },
    });
    const sig = signFakePspPayload(WEBHOOK_SECRET, body);
    const deliveries = await Promise.all(
      Array.from({ length: 10 }, () =>
        api.post('/v1/webhooks/psp/fake', {
          headers: { 'content-type': 'application/json', [FAKE_PSP_SIGNATURE_HEADER]: sig },
          data: body,
        }),
      ),
    );
    expect(deliveries.map((d) => d.status())).toEqual(Array(10).fill(200));

    const receipt = await until(
      async () => json(await api.get(`/v1/payments/${session.paymentId}?t=${session.statusToken}`)),
      (r) => r.status === 'CAPTURED',
    );
    expect(receipt.totalCents).toBe(charged);
    // Un solo cobro en la caja…
    const closed = await until(
      () => posTable(t.id),
      (p) => p.bill?.status === 'CLOSED',
    );
    expect(closed.bill!.payments).toHaveLength(1);
    // …y una sola entrada de puntos: el saldo sube una vez y no vuelve a subir.
    await until(balance, (b) => b === before + points);
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await balance()).toBe(before + points);
  });

  test('criterio 4: 100 pagos a la vez con el mismo cupón, exactamente un canje', async () => {
    // Primera visita del comensal a La Tasca (criterio 3): «Vuelve y te invitamos» (5 €, mínimo 20 €).
    const [coupon] = await until(coupons, (c) => c.length > 0);
    const t = table('Mesa 6');
    await openBill(t.id, [['Jamón ibérico (ración)', 10]]);

    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        pay(
          {
            qrCode: t.code,
            split: { mode: 'AMOUNT', amountCents: 3_000 },
            tip: { kind: 'amount', cents: 0 },
            couponId: coupon!.id,
            guestSessionId: `sys-coupon-${run}-${String(i).padStart(3, '0')}`,
          },
          `sys-coupon-${run}-${i}`,
          userToken,
        ),
      ),
    );
    const winners = results.filter((r) => r.status() === 201);
    expect(winners).toHaveLength(1);
    const winner = await json(winners[0]!);
    expect(winner.discountCents).toBe(500);
    const losers = await Promise.all(
      results.filter((r) => r.status() !== 201).map(async (r) => (await json(r)).code),
    );
    expect(new Set(losers)).toEqual(new Set(['COUPON_UNAVAILABLE']));

    // Al cobrarse, el cupón queda canjeado y desaparece de los del comensal.
    await complete(winner.checkoutUrl);
    await until(coupons, (c) => !c.some((x) => x.id === coupon!.id));
  });
});
