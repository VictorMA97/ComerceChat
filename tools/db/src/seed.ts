// Datos de prueba de la PoC (ARCHITECTURE §16.4). Borra y recrea todo: solo para entornos locales.
// Escribe en los esquemas de todos los servicios con sus paquetes (tools/db, MS F6).
// Uso: pnpm db:seed. Crece con cada hito (P2: caja simulada con carta y cuentas abiertas;
// P4: fidelización, recompensas, promoción «Vuelve y te invitamos», cupones e historial de pagos).
import { sql } from 'drizzle-orm';
import { newId, encryptPii, hashPii } from '@comercechat/service-kit';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
// table-payments (MS F6): cuentas abiertas, pagos históricos y cupones, con su configuración.
import { loadPaymentsEnv } from '@comercechat/table-payments';
import { adminDatabaseUrl } from './admin-url.js';
import * as s from '@comercechat/table-payments/schema';
// analytics (MS F4): los pagos históricos, también en su modelo de lectura.
import { paymentFacts } from '@comercechat/analytics/schema';
// identity es un servicio aparte (MS F5): sus usuarios de prueba, con su clave de datos personales.
import { hashPassword, loadIdentityEnv, POC_TOTP_SECRET } from '@comercechat/identity';
import * as idn from '@comercechat/identity/schema';
// merchant-venues también (MS F5): comercios, locales, mesas y QR firmados con su secreto.
import { generateShortCode, loadVenuesEnv, qrUrl, signQr } from '@comercechat/merchant-venues';
import * as ven from '@comercechat/merchant-venues/schema';
// loyalty también (MS F6): programas, recompensas, promoción, puntos y cupones emitidos.
import * as lo from '@comercechat/loyalty/schema';
// El simulador de caja es un servicio aparte (MS F3): su carta y las cuentas abiertas.
import * as pos from '@comercechat/fake-pos/schema';
import { FAKE_POS_MENU } from '@comercechat/fake-pos';

const env = loadPaymentsEnv();
const { PII_ENCRYPTION_KEY } = loadIdentityEnv();
const { QR_HMAC_SECRET } = loadVenuesEnv();
if (env.NODE_ENV === 'production') throw new Error('El seed no puede ejecutarse en producción');

const PASSWORD = 'poc1234';
const TABLES_PER_LOCATION = 8;

const MENU = FAKE_POS_MENU;

/** Cuentas abiertas al cargar los datos: [número de mesa, platos (nombre, cantidad)]. */
const OPEN_BILLS: [number, [string, number][]][] = [
  [
    1,
    [
      ['Caña', 2],
      ['Patatas bravas', 1],
      ['Croquetas de jamón (6 uds.)', 1],
      ['Huevos rotos con jamón', 1],
    ],
  ],
  [
    2,
    [
      ['Copa de vino tinto', 2],
      ['Jamón ibérico (ración)', 1],
      ['Secreto ibérico', 2],
      ['Tarta de queso', 1],
    ],
  ],
  [
    3,
    [
      ['Vermut de grifo', 1],
      ['Tortilla de patata', 1],
    ],
  ],
];

const MERCHANTS = [
  {
    legalName: 'Casa Pepe Hostelería S.L.',
    taxId: 'B00000001',
    brandName: 'Casa Pepe',
    users: [
      { email: 'owner@casapepe.test', role: 'OWNER' as const },
      { email: 'staff@casapepe.test', role: 'STAFF' as const },
    ],
    location: {
      name: 'Casa Pepe Malasaña',
      address: 'Calle del Espíritu Santo, Malasaña, 28004 Madrid',
      geo: { lng: -3.7052, lat: 40.4262 },
      category: 'restaurant',
    },
  },
  {
    legalName: 'La Tasca de Ana S.L.',
    taxId: 'B00000002',
    brandName: 'La Tasca de Ana',
    users: [{ email: 'owner@tascadeana.test', role: 'OWNER' as const }],
    location: {
      name: 'La Tasca de Ana Ponzano',
      address: 'Calle de Ponzano, Chamberí, 28010 Madrid',
      geo: { lng: -3.7009, lat: 40.4415 },
      category: 'restaurant',
    },
  },
];

const DINERS = [
  { phone: '+34600000001', name: 'Lucía' },
  { phone: '+34600000002', name: 'Marcos' },
  { phone: '+34600000003', name: 'Inés' },
];

// Con el administrador: el seed escribe en los esquemas de todos los servicios.
const pool = new pg.Pool({ connectionString: adminDatabaseUrl() });
const db = drizzle(pool);

try {
  const passwordHash = await hashPassword(PASSWORD);
  const printed: string[] = [];
  const created: {
    merchantId: string;
    locationId: string;
    programId: string;
    tableIds: string[];
    promotionId: string;
  }[] = [];

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      truncate table payments.outbox_events, payments.idempotency_keys, identity.outbox_events,
        venues.outbox_events, loyalty.outbox_events, loyalty.idempotency_keys,
        audit.audit_logs,
        analytics.payment_facts,
        payments.psp_webhook_events, payments.transactions, payments.coupon_redemptions,
        payments.coupons, payments.order_allocations, payments.payments, payments.payment_qr_codes,
        payments.order_items, payments.orders,
        loyalty.coupon_issuances, loyalty.promotions, loyalty.points_ledger_entries,
        loyalty.loyalty_accounts, loyalty.loyalty_rewards, loyalty.loyalty_programs,
        fake_psp.fake_psp_sessions, fake_pos.fake_pos_payments, fake_pos.fake_pos_bill_items,
        fake_pos.fake_pos_bills, fake_pos.fake_pos_menu_items, fake_pos.fake_pos_locations,
        identity.user_consents, identity.users, identity.merchant_user_recovery_codes,
        identity.merchant_users, venues.qr_codes, venues.tables, venues.merchant_locations,
        venues.merchants
        restart identity cascade
    `);

    for (const m of MERCHANTS) {
      const [merchant] = await tx
        .insert(ven.merchants)
        .values({
          legalName: m.legalName,
          taxId: m.taxId,
          brandName: m.brandName,
          // En la PoC no hay KYB real: el comercio se crea ya activo (SPEC §3.3).
          status: 'ACTIVE',
          psp: env.PAYMENT_PROVIDER,
          pspKybStatus: 'APPROVED_SIMULATED',
        })
        .returning();

      await tx.insert(idn.merchantUsers).values(
        m.users.map((u) => ({
          ...u,
          merchantId: merchant!.id,
          passwordHash,
          // OWNER y MANAGER entran con doble factor (ADR-025): secreto de prueba, ver `pnpm poc:totp`.
          ...(u.role === 'OWNER'
            ? {
                mfaEnabled: true,
                mfaSecretEnc: encryptPii(POC_TOTP_SECRET, PII_ENCRYPTION_KEY),
                mfaEnabledAt: new Date(),
              }
            : {}),
        })),
      );

      const [location] = await tx
        .insert(ven.merchantLocations)
        .values({ merchantId: merchant!.id, ...m.location })
        .returning();

      const tableRows = await tx
        .insert(ven.tables)
        .values(
          Array.from({ length: TABLES_PER_LOCATION }, (_, i) => ({
            locationId: location!.id,
            label: `Mesa ${i + 1}`,
            capacity: i < 4 ? 2 : 4,
            // Identificador de la mesa en el software de caja (simulado).
            externalTableId: `M${i + 1}`,
          })),
        )
        .returning();

      const qrs = tableRows.map((t) => {
        const id = newId();
        const q = { id, locationId: location!.id, tableId: t.id, version: 1 };
        return {
          ...q,
          type: 'STATIC_TABLE' as const,
          shortCode: generateShortCode(),
          signature: signQr(QR_HMAC_SECRET, q),
        };
      });
      await tx.insert(ven.qrCodes).values(qrs);

      // Software de caja simulado: carta y cuentas abiertas (ARCHITECTURE §16.4).
      await tx.insert(pos.fakePosLocations).values({ locationId: location!.id, healthy: true });
      await tx
        .insert(pos.fakePosMenuItems)
        .values(MENU.map((item) => ({ locationId: location!.id, ...item })));
      for (const [tableNumber, items] of OPEN_BILLS) {
        const [bill] = await tx
          .insert(pos.fakePosBills)
          .values({ locationId: location!.id, externalTableId: `M${tableNumber}` })
          .returning();
        await tx.insert(pos.fakePosBillItems).values(
          items.map(([name, qty]) => ({
            billId: bill!.id,
            name,
            qty,
            unitPriceCents: MENU.find((m) => m.name === name)!.priceCents,
          })),
        );
      }
      printed.push(`  ${m.brandName}: ${qrUrl(env.WEB_QR_BASE_URL, qrs[0]!.shortCode)}  (Mesa 1)`);

      // Fidelización (P4): 1 punto por euro, sin retención para la demo (SPEC §3.3).
      const [program] = await tx
        .insert(lo.loyaltyPrograms)
        .values({ merchantId: merchant!.id, earnRule: { pointsPerEuro: 1 }, holdHours: 0 })
        .returning();
      await tx.insert(lo.loyaltyRewards).values([
        { programId: program!.id, name: 'Caña gratis', costPoints: 25, discountCents: 250 },
        { programId: program!.id, name: 'Postre gratis', costPoints: 50, discountCents: 600 },
      ]);
      const [promotion] = await tx
        .insert(lo.promotions)
        .values({
          merchantId: merchant!.id,
          template: 'COMEBACK',
          name: 'Vuelve y te invitamos: 5 € en tu próxima visita',
          rules: { discountCents: 500, minSpendCents: 2_000, validDays: 30 },
        })
        .returning();
      created.push({
        merchantId: merchant!.id,
        locationId: location!.id,
        programId: program!.id,
        tableIds: tableRows.map((t) => t.id),
        promotionId: promotion!.id,
      });
    }

    const dinerIds: string[] = [];
    for (const d of DINERS) {
      const [user] = await tx
        .insert(idn.users)
        .values({
          phoneE164Enc: encryptPii(d.phone, PII_ENCRYPTION_KEY),
          phoneHash: hashPii(d.phone, PII_ENCRYPTION_KEY),
          name: d.name,
        })
        .returning();
      await tx.insert(idn.userConsents).values({
        userId: user!.id,
        type: 'TERMS',
        granted: true,
        version: 'poc-1',
        source: 'seed',
      });
      dinerIds.push(user!.id);
    }

    // Lucía es cliente habitual de Casa Pepe: comparte sus datos, tiene puntos y un cupón (P4).
    const casaPepe = created[0]!;
    const [lucia, marcos] = dinerIds as [string, string];
    await tx.insert(idn.userConsents).values({
      userId: lucia,
      type: 'SHARE_WITH_MERCHANT',
      merchantId: casaPepe.merchantId,
      granted: true,
      version: 'poc-1',
      source: 'seed',
    });
    for (const [userId, points] of [
      [lucia, 60],
      [marcos, 20],
    ] as const) {
      const [account] = await tx
        .insert(lo.loyaltyAccounts)
        .values({ userId, programId: casaPepe.programId, balanceCached: points })
        .returning();
      await tx.insert(lo.pointsLedgerEntries).values({
        accountId: account!.id,
        type: 'ADJUST',
        points,
        status: 'AVAILABLE',
        reason: 'Datos de prueba',
        createdBy: 'seed',
      });
    }
    // El cupón lo emite loyalty y lo materializa table-payments con el mismo id (ADR-029): el seed
    // escribe los dos lados a la vez en lugar de esperar al evento CouponIssued.v1.
    const luciaCoupon = {
      id: newId(),
      merchantId: casaPepe.merchantId,
      userId: lucia,
      code: 'CC-LUCIA500',
      title: 'Vuelve y te invitamos: 5 € en tu próxima visita',
      discountCents: 500,
      minSpendCents: 2_000,
      validFrom: new Date(),
      validTo: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    };
    await tx
      .insert(lo.couponIssuances)
      .values({ ...luciaCoupon, promotionId: casaPepe.promotionId });
    await tx.insert(s.coupons).values(luciaCoupon);

    // Historial de pagos de los últimos 7 días, para que la analítica no aparezca vacía.
    let n = 0;
    for (const c of created) {
      for (let day = 1; day <= 7; day++) {
        for (let k = 0; k < 2; k++) {
          n++;
          const amountCents = 1_500 + ((n * 1_337) % 4_500);
          const tipCents = n % 3 === 0 ? Math.round(amountCents * 0.1) : 0;
          const capturedAt = new Date(Date.now() - day * 24 * 3600 * 1000 + k * 2 * 3600 * 1000);
          const [order] = await tx
            .insert(s.orders)
            .values({
              locationId: c.locationId,
              source: 'POS',
              status: 'PAID',
              subtotalCents: amountCents,
              totalCents: amountCents,
            })
            .returning();
          const [payment] = await tx
            .insert(s.payments)
            .values({
              orderId: order!.id,
              locationId: c.locationId,
              merchantId: c.merchantId,
              tableId: c.tableIds[n % c.tableIds.length],
              userId: c === casaPepe && n % 4 === 0 ? (n % 8 === 0 ? lucia : marcos) : null,
              psp: 'fake',
              pspPaymentId: `fps_seed_${n}`,
              method: 'CARD',
              cardLast4: '4242',
              amountCents,
              tipCents,
              platformFeeCents: Math.round(amountCents * 0.005),
              status: 'CAPTURED',
              statementDescriptor: 'COMERCECHAT*SEED',
              splitMode: 'FULL',
              expiresAt: capturedAt,
              capturedAt,
              posRegisteredAt: capturedAt,
              createdAt: capturedAt,
            })
            .returning();
          // Modelo de lectura de la analítica, que en marcha alimenta PaymentCaptured.v1 (ADR-029).
          await tx.insert(paymentFacts).values({
            paymentId: payment!.id,
            merchantId: payment!.merchantId,
            userId: payment!.userId,
            amountCents: payment!.amountCents,
            discountCents: payment!.discountCents,
            tipCents: payment!.tipCents,
            capturedAt,
          });
        }
      }
    }
  });

  console.log(`Seed completado.
  Panel: owner@casapepe.test · staff@casapepe.test · owner@tascadeana.test (contraseña: ${PASSWORD})
  Doble factor de los OWNER: pnpm poc:totp da el código actual (secreto ${POC_TOTP_SECRET})
  Cuentas abiertas en las mesas ${OPEN_BILLS.map(([n]) => n).join(', ')} de cada local.
  Comensales: ${DINERS.map((d) => d.phone).join(', ')} (Lucía tiene 60 puntos y un cupón en Casa Pepe)
  Número de demo para darse de alta: +34600000000 (código 000000)
  QR de ejemplo:
${printed.join('\n')}`);
} finally {
  await pool.end();
}
