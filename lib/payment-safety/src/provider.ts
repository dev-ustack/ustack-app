import { createHmac, timingSafeEqual } from "node:crypto";

export interface Sql {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<void>;
}
export type Transaction = <T>(fn: (db: Sql) => Promise<T>) => Promise<T>;
export type Store = Sql & { withTransaction: Transaction };

/** Unknown means the provider may have accepted money movement. Never refund/retry it blindly. */
export class ProviderError extends Error {
  readonly outcome: "rejected" | "unknown";
  constructor(provider: string, outcome: "rejected" | "unknown", code: string) {
    super(`${provider}: ${code}`);
    this.name = "ProviderError";
    this.outcome = outcome;
  }
}
export function definitelyRejected(error: unknown): boolean {
  return error instanceof ProviderError && error.outcome === "rejected";
}
export function positiveSats(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new ProviderError("Payment", "rejected", "Enter a positive whole-sat amount");
}

export async function providerJson(
  provider: string, url: string, init: RequestInit, mutation = false,
): Promise<Record<string, any>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new ProviderError(provider, "unknown", "connection unavailable; confirmation required");
  }
  if (!response.ok) {
    const rejected = [400, 401, 403, 404, 422].includes(response.status);
    // Never include provider bodies: they can contain account details and credentials.
    throw new ProviderError(provider, rejected ? "rejected" : "unknown", `HTTP ${response.status}`);
  }
  try {
    const json = await response.json();
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error();
    return json;
  } catch {
    throw new ProviderError(provider, mutation ? "unknown" : "rejected", "invalid response");
  }
}

export async function blinkQuery(
  config: { blinkApiKey?: string; blinkApiUrl: string },
  query: string, variables: Record<string, unknown> = {}, mutation = false,
): Promise<Record<string, any>> {
  const json = await providerJson("Blink", config.blinkApiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(config.blinkApiKey ? { "X-API-KEY": config.blinkApiKey } : {}) },
    body: JSON.stringify({ query, variables }),
  }, mutation);
  if (json.errors?.length || !json.data) throw new ProviderError("Blink", mutation ? "unknown" : "rejected", "GraphQL request rejected or incomplete");
  return json.data;
}

/** Svix (Blink) and Standard Webhooks (Lipila) use the same signed-content format. */
export function verifyProviderSignature(
  raw: string, headers: Headers, secret: string | undefined, provider: "blink" | "lipila", now = Date.now(),
): boolean {
  if (!secret) return false;
  const prefix = provider === "blink" ? "svix" : "webhook";
  const id = headers.get(`${prefix}-id`);
  const timestamp = headers.get(`${prefix}-timestamp`);
  const signatures = headers.get(`${prefix}-signature`);
  if (!id || !timestamp || !/^\d+$/.test(timestamp) || !signatures) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const encoded = secret.replace(/^whsec_/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest();
  return signatures.split(/\s+/).some(signature => {
    if (!signature.startsWith("v1,")) return false;
    const actual = Buffer.from(signature.slice(3), "base64");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

/** Financial quotes cannot use invented defaults or a stale display price. */
export async function requireFreshRates(db: Sql, now = Date.now()): Promise<{ priceZmw: number; priceUsd: number }> {
  const row = await db.queryOne<{ price_zmw: string; price_usd: string; fetched_at: string | Date }>(
    `SELECT price_zmw,price_usd,fetched_at FROM btc_prices ORDER BY fetched_at DESC LIMIT 1`,
  );
  const observed = row ? new Date(row.fetched_at).getTime() : NaN;
  const priceZmw = Number(row?.price_zmw);
  const priceUsd = Number(row?.price_usd);
  if (!Number.isFinite(observed) || now - observed > 120_000 || observed > now + 30_000
    || !Number.isFinite(priceZmw) || priceZmw <= 0 || !Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new ProviderError("Price", "rejected", "A fresh exchange rate is unavailable. Please try again shortly.");
  }
  return { priceZmw, priceUsd };
}

/**
 * Durable send barrier in existing transaction metadata. An interrupted call
 * stays submitting: no process may send again until independently reconciled.
 * This deliberately favours holding funds for review over duplicate payments.
 */
export async function guardedMovement<T>(
  store: Store, transactionId: string, key: string, send: () => Promise<T>,
): Promise<T> {
  const cached = await store.withTransaction(async db => {
    const row = await db.queryOne<{ metadata: Record<string, any> | null }>(
      `SELECT metadata FROM transactions WHERE id=$1 FOR UPDATE`, [transactionId],
    );
    if (!row) throw new ProviderError("Payment", "rejected", "transaction not found");
    const operation = row.metadata?.providerOperations?.[key];
    if (operation?.status === "confirmed") return { result: operation.result as T };
    if (operation) throw new ProviderError("Payment", "unknown", "previous attempt requires reconciliation");
    await db.execute(
      `UPDATE transactions SET metadata=COALESCE(metadata,'{}'::jsonb) || jsonb_build_object(
        'providerOperations',COALESCE(metadata->'providerOperations','{}'::jsonb) || jsonb_build_object($2::text,$3::jsonb)
       ),updated_at=NOW() WHERE id=$1`,
      [transactionId, key, JSON.stringify({ status: "submitting", startedAt: new Date().toISOString() })],
    );
    return null;
  });
  if (cached) return cached.result;
  let result: T;
  try {
    result = await send();
  } catch (error) {
    // A definitive rejection is recorded too; the same operation is never retried blindly.
    await store.execute(
      `UPDATE transactions SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),ARRAY['providerOperations',$2::text],$3::jsonb),updated_at=NOW() WHERE id=$1`,
      [transactionId, key, JSON.stringify({ status: definitelyRejected(error) ? "rejected" : "unknown" })],
    );
    throw error;
  }
  await store.execute(
    `UPDATE transactions SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),ARRAY['providerOperations',$2::text],$3::jsonb),updated_at=NOW() WHERE id=$1`,
    [transactionId, key, JSON.stringify({ status: "confirmed", result })],
  );
  return result;
}
