import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';
import type { ClaimPointsResponse, CouponView, LoyaltyView } from '@comercechat/shared-types';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import {
  AppError,
  OutboxRelayService,
  QueueName,
  QueueService,
  IdempotencyService,
} from '@comercechat/service-kit';
import { DB, type Database, type Tx } from '../db/client.js';
import {
  loyaltyAccounts,
  loyaltyPrograms,
  loyaltyRewards,
  pointsLedgerEntries,
  promotions,
} from '../schema/loyalty.js';
import { VenuesClient } from '../clients/venues-client.js';
import { PaymentsClient } from '../clients/payments-client.js';
import { CouponIssuer, type IssuedCoupon } from './coupon-issuer.service.js';
import { pointsFor } from '../public/loyalty-directory.js';

const REWARD_COUPON_VALID_DAYS = 30;

type ProgramRow = typeof loyaltyPrograms.$inferSelect;

/** Lo que hace falta de un pago capturado para apuntar sus puntos (evento o reclamación). */
interface EarnablePayment {
  id: string;
  merchantId: string;
  /** Sin usuario no hay puntos: el pago se puede reclamar después (FR-USR-02). */
  userId: string | null;
  /** Lo que cubre el pago, incluida la parte pagada con cupón. */
  amountCents: number;
  discountCents: number;
}

@Injectable()
export class LoyaltyService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(LoyaltyService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly coupons: CouponIssuer,
    private readonly payments: PaymentsClient,
    private readonly venues: VenuesClient,
    private readonly relay: OutboxRelayService,
    private readonly queues: QueueService,
    private readonly idempotency: IdempotencyService,
  ) {
    this.queues.registerWorker(
      QueueName.LOYALTY,
      async (job) => {
        if (job.name === 'purge-idempotency-keys') await this.idempotency.purgeExpired();
        else await this.releasePending();
      },
      1,
    );
  }

  onModuleInit(): void {
    // Puntos automáticos para pagos de usuarios identificados. Idempotente (índice único por pago).
    this.relay.on('loyalty', 'PaymentCaptured.v1', async ({ payload: p }) => {
      const { issued } = await this.earnForPayment({
        id: p.paymentId,
        merchantId: p.merchantId,
        userId: p.userId,
        amountCents: p.amountCents,
        discountCents: p.discountCents,
      });
      await this.coupons.deliver(issued);
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.queues.runsWorkers) return;
    await this.queues.schedule(QueueName.LOYALTY, 'release-pending-points', 5 * 60_000);
    // Las Idempotency-Key del canje están en el esquema de loyalty (MS F6): las purga este servicio.
    await this.queues.schedule(QueueName.LOYALTY, 'purge-idempotency-keys', 60 * 60_000);
  }

  async programFor(
    merchantId: string,
    db: Pick<Database, 'query'> = this.db,
  ): Promise<ProgramRow | null> {
    return (
      (await db.query.loyaltyPrograms.findFirst({
        where: and(
          eq(loyaltyPrograms.merchantId, merchantId),
          eq(loyaltyPrograms.status, 'ACTIVE'),
        ),
      })) ?? null
    );
  }

  /**
   * Asigna los puntos de un pago capturado a su usuario. Devuelve los puntos nuevos (0 si ya se
   * habían dado) y los cupones de bienvenida emitidos si es su primera visita al comercio.
   */
  async earnForPayment(
    p: EarnablePayment,
    tx?: Tx,
  ): Promise<{ points: number; newCoupons: CouponView[]; issued: IssuedCoupon[] }> {
    const run = async (t: Tx) => {
      if (!p.userId) return { points: 0, newCoupons: [], issued: [] };
      const program = await this.programFor(p.merchantId, t);
      if (!program) return { points: 0, newCoupons: [], issued: [] };
      const points = pointsFor(program, p.amountCents - p.discountCents);
      const account = await this.lockAccount(t, p.userId, program.id);

      const [previous] = await t
        .select({ n: sql<number>`count(*)::int` })
        .from(pointsLedgerEntries)
        .where(
          and(eq(pointsLedgerEntries.accountId, account.id), eq(pointsLedgerEntries.type, 'EARN')),
        );

      const status = program.holdHours > 0 ? 'PENDING' : 'AVAILABLE';
      const [entry] = await t
        .insert(pointsLedgerEntries)
        .values({
          accountId: account.id,
          type: 'EARN',
          points,
          status,
          paymentId: p.id,
          availableAt: new Date(Date.now() + program.holdHours * 3_600_000),
        })
        .onConflictDoNothing()
        .returning();
      if (!entry) return { points: 0, newCoupons: [], issued: [] };
      if (status === 'AVAILABLE') await this.addToBalance(t, account.id, points);

      const welcome =
        (previous?.n ?? 0) === 0
          ? await this.issueWelcomeCoupons(t, p.merchantId, p.userId)
          : { views: [], rows: [] };
      return { points, newCoupons: welcome.views, issued: welcome.rows };
    };
    return tx ? run(tx) : this.db.transaction(run);
  }

  /**
   * Reclamar los puntos de un pago hecho sin cuenta (FR-USR-02): hace falta el token del pago, que
   * esté capturado, que no sea de otro usuario y que no hayan pasado 24 h.
   */
  async claim(
    userId: string,
    paymentId: string,
    statusToken: string,
  ): Promise<ClaimPointsResponse> {
    // table-payments valida el token, el estado, el dueño y el plazo, y asigna el pago al usuario.
    const p = await this.payments.claim(paymentId, { userId, statusToken });
    const brandName = (await this.venues.merchantNames([p.merchantId])).get(p.merchantId) ?? '';
    const { response, issued } = await this.db.transaction(async (tx) => {
      const { points, newCoupons, issued } = await this.earnForPayment(p, tx);
      const program = await this.programFor(p.merchantId, tx);
      const account = program
        ? await tx.query.loyaltyAccounts.findFirst({
            where: and(
              eq(loyaltyAccounts.userId, userId),
              eq(loyaltyAccounts.programId, program.id),
            ),
          })
        : undefined;
      return {
        response: {
          pointsEarned: points,
          balance: account?.balanceCached ?? 0,
          merchant: { id: p.merchantId, brandName },
          newCoupons,
        },
        issued,
      };
    });
    await this.coupons.deliver(issued);
    return response;
  }

  /**
   * Canjea una recompensa por un cupón de un solo uso (FR-LOY-03), con Idempotency-Key obligatoria (ADR-015, NFR-11): la misma clave devuelve el mismo cupón
   * sin un segundo REDEEM. El ámbito incluye al usuario para que dos comensales no compartan claves.
   */
  async redeemReward(
    userId: string,
    rewardId: string,
    idempotencyKey: string | undefined,
  ): Promise<CouponView> {
    return this.idempotency.run(`reward-redeem:${userId}`, idempotencyKey, { rewardId }, () =>
      this.redeemRewardOnce(userId, rewardId),
    );
  }

  private async redeemRewardOnce(userId: string, rewardId: string): Promise<CouponView> {
    const { view, coupon } = await this.db.transaction(async (tx) => {
      const reward = await tx.query.loyaltyRewards.findFirst({
        where: and(eq(loyaltyRewards.id, rewardId), eq(loyaltyRewards.active, true)),
        with: { program: true },
      });
      if (!reward)
        throw new AppError('REWARD_NOT_FOUND', HttpStatus.NOT_FOUND, 'Recompensa no encontrada');
      const account = await this.lockAccount(tx, userId, reward.programId);
      if (account.balanceCached < reward.costPoints) {
        throw new AppError(
          'NOT_ENOUGH_POINTS',
          HttpStatus.CONFLICT,
          `Te faltan ${reward.costPoints - account.balanceCached} puntos`,
        );
      }
      const coupon = await this.coupons.issue(tx, {
        merchantId: reward.program.merchantId,
        userId,
        title: reward.name,
        discountCents: reward.discountCents,
        validDays: REWARD_COUPON_VALID_DAYS,
        rewardId: reward.id,
      });
      await tx.insert(pointsLedgerEntries).values({
        accountId: account.id,
        type: 'REDEEM',
        points: -reward.costPoints,
        status: 'AVAILABLE',
        couponId: coupon!.id,
        reason: `Recompensa: ${reward.name}`,
      });
      await this.addToBalance(tx, account.id, -reward.costPoints);
      const names = await this.venues.merchantNames([reward.program.merchantId]);
      return {
        view: this.coupons.toView(coupon!, names.get(reward.program.merchantId) ?? ''),
        coupon: coupon!,
      };
    });
    await this.coupons.deliver([coupon]);
    return view;
  }

  async view(userId: string): Promise<LoyaltyView[]> {
    const accounts = await this.db.query.loyaltyAccounts.findMany({
      where: eq(loyaltyAccounts.userId, userId),
      with: { program: { with: { rewards: true } } },
    });
    const names = await this.venues.merchantNames(accounts.map((a) => a.program.merchantId));
    const pending = accounts.length
      ? await this.db
          .select({
            accountId: pointsLedgerEntries.accountId,
            points: sql<number>`coalesce(sum(${pointsLedgerEntries.points}), 0)::int`,
          })
          .from(pointsLedgerEntries)
          .where(
            and(
              inArray(
                pointsLedgerEntries.accountId,
                accounts.map((a) => a.id),
              ),
              eq(pointsLedgerEntries.status, 'PENDING'),
            ),
          )
          .groupBy(pointsLedgerEntries.accountId)
      : [];
    return accounts.map((a) => ({
      merchant: { id: a.program.merchantId, brandName: names.get(a.program.merchantId) ?? '' },
      balance: a.balanceCached,
      pendingPoints: pending.find((p) => p.accountId === a.id)?.points ?? 0,
      pointsPerEuro: a.program.earnRule.pointsPerEuro,
      rewards: a.program.rewards
        .filter((r) => r.active)
        .sort((x, y) => x.costPoints - y.costPoints)
        .map((r) => ({
          id: r.id,
          name: r.name,
          costPoints: r.costPoints,
          discountCents: r.discountCents,
        })),
    }));
  }

  /** PENDING → AVAILABLE pasado el periodo de retención (ARCHITECTURE §13). */
  async releasePending(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const due = await tx
        .update(pointsLedgerEntries)
        .set({ status: 'AVAILABLE' })
        .where(
          and(
            eq(pointsLedgerEntries.status, 'PENDING'),
            lte(pointsLedgerEntries.availableAt, new Date()),
          ),
        )
        .returning();
      for (const e of due) await this.addToBalance(tx, e.accountId, e.points);
      return due.length;
    });
  }

  private async lockAccount(tx: Tx, userId: string, programId: string) {
    await tx.insert(loyaltyAccounts).values({ userId, programId }).onConflictDoNothing();
    const [account] = await tx
      .select()
      .from(loyaltyAccounts)
      .where(and(eq(loyaltyAccounts.userId, userId), eq(loyaltyAccounts.programId, programId)))
      .for('update');
    return account!;
  }

  private async addToBalance(tx: Tx, accountId: string, delta: number): Promise<void> {
    await tx
      .update(loyaltyAccounts)
      .set({ balanceCached: sql`${loyaltyAccounts.balanceCached} + ${delta}` })
      .where(eq(loyaltyAccounts.id, accountId));
  }

  /** «Vuelve y te invitamos» (FR-CPN-01): cupón para la próxima visita tras la primera. */
  private async issueWelcomeCoupons(
    tx: Tx,
    merchantId: string,
    userId: string,
  ): Promise<{ views: CouponView[]; rows: IssuedCoupon[] }> {
    const active = await tx
      .select()
      .from(promotions)
      .where(
        and(
          eq(promotions.merchantId, merchantId),
          eq(promotions.template, 'COMEBACK'),
          eq(promotions.status, 'ACTIVE'),
        ),
      );
    const brandName = active.length
      ? ((await this.venues.merchantNames([merchantId])).get(merchantId) ?? '')
      : '';
    const issued: CouponView[] = [];
    const rows: IssuedCoupon[] = [];
    for (const promo of active) {
      const coupon = await this.coupons.issue(tx, {
        merchantId,
        userId,
        title: promo.name,
        discountCents: promo.rules.discountCents,
        minSpendCents: promo.rules.minSpendCents,
        validDays: promo.rules.validDays,
        promotionId: promo.id,
      });
      if (coupon) {
        issued.push(this.coupons.toView(coupon, brandName));
        rows.push(coupon);
      }
    }
    if (issued.length)
      this.logger.log(`Cupones de bienvenida para el usuario ${userId}: ${issued.length}`);
    return { views: issued, rows };
  }
}
