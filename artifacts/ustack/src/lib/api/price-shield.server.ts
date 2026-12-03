import { getServerConfig } from "../config.server.ts";
import { execute, query, queryOne, withTransaction } from "../db/index.server.ts";
import {
  calculatePriceChangePct,
  select24HourReference,
  shouldRearmPriceShield,
  shouldTriggerPriceShield,
} from "../price-shield-math.ts";
import { sendExpoPush } from "./stack-contributions.server.ts";
import { validMarketSnapshot } from "@workspace/payment-safety";

const SATS_PER_BTC = 100_000_000;
const HISTORY_TOLERANCE_SECONDS = 90 * 60;

type BlinkPricePoint = {
  timestamp: number;
  price: { base: number; offset: number; currencyUnit?: string; formattedAmount?: string };
};

export interface BlinkPriceSnapshot {
  priceUsd: number;
  priceZmw: number;
  change24hPct: number | null;
  referencePriceUsd: number | null;
  referenceAt: string | null;
  observedAt: string;
}

function decimalFromBaseOffset(base: number, offset: number): number {
  if (!Number.isFinite(base) || !Number.isInteger(offset) || offset < 0 || offset > 18) {
    throw new Error("Blink returned an invalid price value");
  }
  return base / 10 ** offset;
}

export async function fetchBlinkPriceSnapshot(now = new Date()): Promise<BlinkPriceSnapshot> {
  const config = getServerConfig();
  const response = await fetch(config.blinkApiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query UStackPriceShieldV1 {
        realtimePrice(currency: "USD") {
          timestamp
          denominatorCurrency
          btcSatPrice { base offset }
        }
        realtimePriceZmw: realtimePrice(currency: "ZMW") {
          timestamp
          denominatorCurrency
          btcSatPrice { base offset }
        }
        btcPriceList(range: ONE_DAY) {
          timestamp
          price { base offset currencyUnit }
        }
        currencyConversionEstimation(amount: 1, currency: "ZMW") {
          btcSatAmount
          timestamp
        }
      }`,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Blink price request failed (${response.status})`);
  const payload = await response.json() as {
    data?: {
      realtimePrice?: { timestamp: number; denominatorCurrency: string; btcSatPrice: { base: number; offset: number } };
      realtimePriceZmw?: { timestamp: number; denominatorCurrency: string; btcSatPrice: { base: number; offset: number } };
      btcPriceList?: BlinkPricePoint[];
      currencyConversionEstimation?: { btcSatAmount: number; timestamp: number };
    };
    errors?: { message: string }[];
  };
  if (payload.errors?.length) throw new Error(payload.errors[0].message);

  const realtime = payload.data?.realtimePrice;
  const realtimeZmw = payload.data?.realtimePriceZmw;
  const conversionZmw = payload.data?.currencyConversionEstimation;
  if (!realtime || realtime.denominatorCurrency !== "USD"
    || !realtimeZmw || realtimeZmw.denominatorCurrency !== "ZMW"
    || !conversionZmw?.btcSatAmount) {
    throw new Error("Blink did not return a usable USD and ZMW price");
  }

  // Blink's realtimePrice is minor display-currency units per sat. USD has two
  // fraction digits, so convert cents/sat to dollars/BTC.
  const usdMinorUnitsPerSat = decimalFromBaseOffset(realtime.btcSatPrice.base, realtime.btcSatPrice.offset);
  const priceUsd = usdMinorUnitsPerSat * SATS_PER_BTC / 100;
  // realtimePrice is in minor units/sat; ZMW, like USD, has two fraction digits.
  // The conversion estimate is also requested and validated as an independent
  // Blink quote, but realtimePrice preserves precision for the displayed rate.
  const zmwMinorUnitsPerSat = decimalFromBaseOffset(realtimeZmw.btcSatPrice.base, realtimeZmw.btcSatPrice.offset);
  const priceZmw = zmwMinorUnitsPerSat * SATS_PER_BTC / 100;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0 || !Number.isFinite(priceZmw) || priceZmw <= 0) {
    throw new Error("Blink returned a non-positive BTC exchange rate");
  }

  const observedSeconds = Number(realtime.timestamp);
  if (!Number.isFinite(observedSeconds) || observedSeconds <= 0) throw new Error("Blink price timestamp is invalid");
  const targetSeconds = observedSeconds - 24 * 60 * 60;
  const history = (payload.data?.btcPriceList ?? [])
    .filter((point) => point.price.currencyUnit === "USDCENT" && point.timestamp > 0)
    .map((point) => ({
      timestamp: point.timestamp,
      priceUsd: decimalFromBaseOffset(point.price.base, point.price.offset) / 100,
    }));
  const reference = select24HourReference(history, targetSeconds, HISTORY_TOLERANCE_SECONDS);
  const referencePriceUsd = reference?.priceUsd ?? null;
  const change24hPct = referencePriceUsd
    ? calculatePriceChangePct(priceUsd, referencePriceUsd)
    : null;

  const observedAt = new Date(observedSeconds * 1000);
  for (const timestamp of [observedSeconds, realtimeZmw.timestamp, conversionZmw.timestamp]) {
    if (!Number.isFinite(Number(timestamp))
      || now.getTime() - Number(timestamp) * 1000 > 120_000
      || Number(timestamp) * 1000 - now.getTime() > 30_000) {
      throw new Error("Blink's current price timestamp is stale");
    }
  }

  return {
    priceUsd,
    priceZmw,
    change24hPct,
    referencePriceUsd,
    referenceAt: reference ? new Date(reference.timestamp * 1000).toISOString() : null,
    observedAt: observedAt.toISOString(),
  };
}

export async function storeBlinkPriceSnapshot(snapshot: BlinkPriceSnapshot): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.execute(`INSERT INTO price_shield_config(id) VALUES(1) ON CONFLICT(id) DO NOTHING`);
    await tx.execute(
      `INSERT INTO btc_prices(
         price_usd,price_zmw,fetched_at,change_24h_pct,reference_price_usd,reference_at
       ) VALUES($1,$2,$3,$4,$5,$6)`,
      [snapshot.priceUsd, snapshot.priceZmw, snapshot.observedAt,
        snapshot.change24hPct, snapshot.referencePriceUsd, snapshot.referenceAt],
    );
    await tx.execute(
      `UPDATE price_shield_config
       SET last_price_error_at=NULL,last_price_error_code=NULL,updated_at=NOW()
       WHERE id=1`,
    );
  });
}

export async function markPriceFeedStale(errorCode: string): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.execute(`INSERT INTO price_shield_config(id) VALUES(1) ON CONFLICT(id) DO NOTHING`);
    await tx.execute(
      `UPDATE price_shield_config
       SET last_price_error_at=NOW(),last_price_error_code=$1,updated_at=NOW()
       WHERE id=1`,
      [errorCode.slice(0, 80)],
    );
  });
}

type PriceShieldConfig = {
  downside_threshold_pct: string | number;
  recovery_threshold_pct: string | number;
  monitoring_interval_seconds: number;
  is_armed: boolean;
  active_event_id: string | null;
  last_observed_at?: string | Date | null;
};

export async function evaluatePriceShield(snapshot: BlinkPriceSnapshot): Promise<void> {
  if (!validMarketSnapshot(snapshot)) return;
  if (snapshot.change24hPct == null || snapshot.referencePriceUsd == null || snapshot.referenceAt == null) return;
  const change24hPct = snapshot.change24hPct;

  const eventId = await withTransaction(async (tx) => {
    // Data seeding, not schema migration: Publish transfers schema, not dev rows.
    await tx.execute(`INSERT INTO price_shield_config(id) VALUES(1) ON CONFLICT(id) DO NOTHING`);
    const config = await tx.queryOne<PriceShieldConfig>(
      `SELECT downside_threshold_pct,recovery_threshold_pct,is_armed,active_event_id,last_observed_at
       FROM price_shield_config WHERE id=1 FOR UPDATE`,
    );
    if (!config) return null;
    if (config.last_observed_at
      && new Date(config.last_observed_at).getTime() > new Date(snapshot.observedAt).getTime()) return null;
    await tx.execute(`UPDATE price_shield_config SET last_observed_at=$1 WHERE id=1`, [snapshot.observedAt]);

    const downside = Number(config.downside_threshold_pct);
    if (config.active_event_id && shouldRearmPriceShield(change24hPct, Number(config.recovery_threshold_pct))) {
      await tx.execute(
        `UPDATE price_shield_market_events SET status='recovered',recovered_at=NOW()
         WHERE id=$1 AND status='active'`,
        [config.active_event_id],
      );
      await tx.execute(
        `UPDATE price_shield_config SET is_armed=TRUE,active_event_id=NULL,updated_at=NOW() WHERE id=1`,
      );
      config.is_armed = true;
      config.active_event_id = null;
    }

    if (config.active_event_id) return config.active_event_id;
    if (!shouldTriggerPriceShield(change24hPct, downside, config.is_armed)) return null;

    const event = await tx.queryOne<{ id: string }>(
      `INSERT INTO price_shield_market_events(
         reference_price_usd,current_price_usd,change_pct,reference_at,observed_at,status
       ) VALUES($1,$2,$3,$4,$5,'active') RETURNING id`,
      [snapshot.referencePriceUsd, snapshot.priceUsd, snapshot.change24hPct, snapshot.referenceAt, snapshot.observedAt],
    );
    if (!event) return null;
    await tx.execute(
      `UPDATE price_shield_config SET is_armed=FALSE,active_event_id=$1,updated_at=NOW() WHERE id=1`,
      [event.id],
    );
    return event.id;
  });
  if (!eventId) return;

  const eligible = await query<{
    id: string; user_id: string; name: string; vault_type: "stack" | "hodl";
    current_sats: string | number; push_token: string | null;
  }>(
    `SELECT v.id,v.user_id,v.name,v.vault_type,v.current_sats,p.push_token
     FROM vaults v LEFT JOIN profiles p ON p.user_id=v.user_id
     WHERE v.status='active' AND v.price_shield_enabled=TRUE AND v.current_sats>0
     ORDER BY v.id`,
  );

  for (const vault of eligible) {
    const sats = Number(vault.current_sats);
    const valueZmw = sats * snapshot.priceZmw / SATS_PER_BTC;
    const percentage = Math.abs(snapshot.change24hPct).toFixed(1);
    const title = "🛡️ PriceShield Alert";
    const vaultLabel = vault.vault_type === "stack" ? "Stack" : "Vault";
    const body = `Bitcoin is down ${percentage}% over the past 24 hours.\n\nYour ${vault.name} ${vaultLabel} is exposed to this price movement.\n\nCurrent BTC balance: ${sats.toLocaleString()} sats\nCurrent Vault value: K${valueZmw.toFixed(2)}\nCurrent BTC exposure: K${valueZmw.toFixed(2)}\n\nWould you like to review your BTC exposure?`;
    const data = {
      type: "price_shield_alert",
      eventId,
      vaultId: vault.id,
      amountSats: sats,
      valueZmw: Number(valueZmw.toFixed(2)),
      change24hPct: snapshot.change24hPct,
    };
    await withTransaction(async (tx) => {
      // Serialize against recovery and settings updates; don't send a late alert
      // for a recovered event, a disabled vault, or BTC already withdrawn.
      const currentEvent = await tx.queryOne<{ id: string }>(
        `SELECT id FROM price_shield_config
         WHERE id=1 AND active_event_id=$1 FOR UPDATE`,
        [eventId],
      );
      if (!currentEvent) return null;
      const exposure = await tx.queryOne<{ current_sats: string | number }>(
        `SELECT current_sats FROM vaults
         WHERE id=$1 AND user_id=$2 AND price_shield_enabled=TRUE
           AND status='active' AND current_sats>0 FOR UPDATE`,
        [vault.id, vault.user_id],
      );
      if (!exposure) return null;
      // Retry next tick if a deposit/withdrawal changed the captured exposure.
      if (Number(exposure.current_sats) !== sats) return null;
      const association = await tx.queryOne<{ id: string }>(
        `INSERT INTO price_shield_event_vaults(event_id,vault_id,user_id,btc_balance_sats,value_zmw)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT(event_id,vault_id) DO NOTHING RETURNING id`,
        [eventId, vault.id, vault.user_id, sats, valueZmw],
      );
      if (!association) return null;
      const notification = await tx.queryOne<{ id: string }>(
        `INSERT INTO notifications(user_id,kind,title,body,data)
         VALUES($1,'price_shield',$2,$3,$4::jsonb) RETURNING id`,
        [vault.user_id, title, body, JSON.stringify(data)],
      );
      if (notification) {
        await tx.execute(
          `UPDATE price_shield_event_vaults SET notification_id=$1 WHERE id=$2`,
          [notification.id, association.id],
        );
        await tx.execute(
          `INSERT INTO price_shield_push_outbox(notification_id,user_id,channel)
           VALUES($1,$2,'push'),($1,$2,'email')
           ON CONFLICT(notification_id,channel) DO NOTHING`,
          [notification.id, vault.user_id],
        );
        await tx.execute(
          `INSERT INTO price_shield_audit(event_id,vault_id,user_id,notification_id,action,metadata)
           VALUES($1,$2,$3,$4,'notification_created',$5::jsonb)`,
          [eventId, vault.id, vault.user_id, notification.id,
            JSON.stringify({ balanceSats: sats, valueZmw: Number(valueZmw.toFixed(2)) })],
        );
      }
      return notification?.id ?? null;
    });
  }
}

type PendingPriceShieldPush = {
  notification_id: string;
  user_id: string;
  attempt_count: number;
  title: string;
  body: string;
  data: Record<string, unknown>;
  push_token: string | null;
  attempt_id: string;
};

export async function deliverPendingPriceShieldPushes(limit = 25): Promise<number> {
  const claimed = await withTransaction(async (tx) => {
    const rows = await tx.query<Omit<PendingPriceShieldPush, "attempt_id">>(
      `SELECT o.notification_id,o.user_id,o.attempt_count,n.title,n.body,n.data,p.push_token
       FROM price_shield_push_outbox o
       JOIN notifications n ON n.id=o.notification_id
       LEFT JOIN profiles p ON p.user_id=o.user_id
       WHERE o.channel='push' AND o.attempt_count<10 AND (
         (o.status IN ('pending','failed') AND o.next_attempt_at<=NOW())
         OR (o.status='sending' AND o.lease_until<NOW())
       )
       ORDER BY o.next_attempt_at,o.created_at
       LIMIT $1 FOR UPDATE OF o SKIP LOCKED`,
      [Math.max(1, Math.min(25, Math.floor(limit)))],
    );
    const pending: PendingPriceShieldPush[] = [];
    for (const row of rows) {
      const attempt = await tx.queryOne<{ id: string }>(
        `WITH attempt AS (SELECT gen_random_uuid() AS id)
         INSERT INTO price_shield_audit(id,attempt_id,user_id,notification_id,action,metadata)
         SELECT id,id,$1,$2,'push_attempted',$3::jsonb FROM attempt RETURNING id`,
        [row.user_id, row.notification_id, JSON.stringify({ attemptNumber: Number(row.attempt_count) + 1 })],
      );
      if (!attempt) continue;
      await tx.execute(
        `UPDATE price_shield_push_outbox
         SET status='sending',attempt_count=attempt_count+1,last_attempt_at=NOW(),
             lease_until=NOW()+INTERVAL '10 minutes',last_error=NULL
         WHERE notification_id=$1 AND channel='push'`,
        [row.notification_id],
      );
      pending.push({ ...row, attempt_count: Number(row.attempt_count) + 1, attempt_id: attempt.id });
    }
    return pending;
  });

  for (const item of claimed) {
    const result = item.push_token
      ? await sendExpoPush(item.push_token, item.title, item.body, {
        ...item.data,
        notificationId: item.notification_id,
      })
      : { accepted: false, error: "No registered push token" };
    const retrySeconds = result.accepted
      ? 0
      : Math.min(3600, 30 * 2 ** Math.min(item.attempt_count - 1, 7));
    await withTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO price_shield_audit(
           user_id,notification_id,attempt_id,action,metadata
         ) VALUES($1,$2,$3,$4,$5::jsonb)`,
        [item.user_id, item.notification_id, item.attempt_id,
          result.accepted ? "push_accepted" : "push_failed",
          JSON.stringify({
            httpStatus: result.httpStatus ?? null,
            error: result.error?.slice(0, 400) ?? null,
            acceptedByExpo: result.accepted,
          })],
      );
      await tx.execute(
        `UPDATE price_shield_push_outbox
         SET status=$2,lease_until=NULL,
             next_attempt_at=NOW()+($3::double precision * INTERVAL '1 second'),
             last_error=$4,
             accepted_at=CASE WHEN $2='accepted' THEN NOW() ELSE accepted_at END
         WHERE notification_id=$1 AND channel='push' AND status='sending' AND attempt_count=$5`,
        [item.notification_id, result.accepted ? "accepted" : "failed", retrySeconds,
          result.accepted ? null : (result.error ?? "Push delivery failed").slice(0, 400),
          item.attempt_count],
      );
    });
  }
  return claimed.length;
}

export async function runPriceShieldTick(now = new Date()): Promise<BlinkPriceSnapshot> {
  const snapshot = await fetchBlinkPriceSnapshot(now);
  await storeBlinkPriceSnapshot(snapshot);
  await evaluatePriceShield(snapshot);
  return snapshot;
}

export type PriceShieldUserAction = "review_opened" | "review_cancelled";

export async function recordPriceShieldUserAction(
  userId: string,
  eventId: string,
  vaultId: string,
  action: PriceShieldUserAction,
): Promise<boolean> {
  const association = await queryOne<{ id: string; notification_id: string | null }>(
    `SELECT id,notification_id FROM price_shield_event_vaults
     WHERE user_id=$1 AND event_id=$2 AND vault_id=$3`,
    [userId, eventId, vaultId],
  );
  if (!association) return false;
  if (action === "review_cancelled") {
    const review = await queryOne<{ id: string }>(
      `SELECT id FROM price_shield_audit
       WHERE user_id=$1 AND event_id=$2 AND vault_id=$3 AND action='review_opened'
       LIMIT 1`,
      [userId, eventId, vaultId],
    );
    if (!review) return false;
  }
  await execute(
    `INSERT INTO price_shield_audit(event_id,vault_id,user_id,notification_id,action)
     VALUES($1,$2,$3,$4,$5)`,
    [eventId, vaultId, userId, association.notification_id, action],
  );
  return true;
}

export async function acknowledgePriceShieldAlert(userId: string, eventId: string, vaultId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const result = await tx.queryOne<{ id: string; notification_id: string | null }>(
      `UPDATE price_shield_event_vaults SET status='acknowledged',acknowledged_at=NOW()
       WHERE user_id=$1 AND event_id=$2 AND vault_id=$3 AND status='sent'
       RETURNING id,notification_id`,
      [userId, eventId, vaultId],
    );
    if (result) {
      await tx.execute(
        `INSERT INTO price_shield_audit(event_id,vault_id,user_id,notification_id,action)
         VALUES($1,$2,$3,$4,'keep_btc') ON CONFLICT DO NOTHING`,
        [eventId, vaultId, userId, result.notification_id],
      );
      return true;
    }
    const prior = await tx.queryOne<{ id: string }>(
      `SELECT id FROM price_shield_event_vaults
       WHERE user_id=$1 AND event_id=$2 AND vault_id=$3 AND status='acknowledged'`,
      [userId, eventId, vaultId],
    );
    return !!prior;
  });
}

/**
 * Future per-vault conversion code must call this only after its ledger
 * transaction is confirmed. The V1 application deliberately has no caller.
 */
export async function recordConfirmedPriceShieldConversion(
  userId: string,
  eventId: string,
  vaultId: string,
  transactionId: string,
): Promise<void> {
  const transaction = await queryOne<{ id: string }>(
    `SELECT id FROM transactions
     WHERE id=$1 AND user_id=$2 AND vault_id=$3
       AND type='price_shield_conversion' AND status='confirmed'`,
    [transactionId, userId, vaultId],
  );
  if (!transaction) throw new Error("A confirmed per-vault conversion transaction is required");
  await execute(
    `INSERT INTO price_shield_audit(event_id,vault_id,user_id,transaction_id,action)
     SELECT $1,$2,$3,$4,'conversion_confirmed'
     WHERE EXISTS (
       SELECT 1 FROM price_shield_event_vaults
       WHERE event_id=$1 AND vault_id=$2 AND user_id=$3
     ) ON CONFLICT DO NOTHING`,
    [eventId, vaultId, userId, transactionId],
  );
}

export async function recordFailedPriceShieldConversion(
  userId: string,
  eventId: string,
  vaultId: string,
  attemptId: string,
  failureCode: string,
): Promise<void> {
  await execute(
    `INSERT INTO price_shield_audit(event_id,vault_id,user_id,attempt_id,action,metadata)
     SELECT $1,$2,$3,$4,'conversion_failed',$5::jsonb
     WHERE EXISTS (
       SELECT 1 FROM price_shield_event_vaults
       WHERE event_id=$1 AND vault_id=$2 AND user_id=$3
     ) ON CONFLICT DO NOTHING`,
    [eventId, vaultId, userId, attemptId, JSON.stringify({ failureCode: failureCode.slice(0, 80) })],
  );
}

export async function getPriceShieldConfig(): Promise<PriceShieldConfig | null> {
  return queryOne<PriceShieldConfig>(
    `SELECT downside_threshold_pct,recovery_threshold_pct,monitoring_interval_seconds,is_armed,active_event_id
     FROM price_shield_config WHERE id=1`,
  );
}
