import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { queryOne } from "../db/index.server";
import { isBtcPriceStale } from "../price-shield-math";

export const getBtcPrice = createServerFn({ method: "POST" })
  .inputValidator(z.object({ forceRefresh: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const price = await queryOne<{
      price_usd: string | number;
      price_zmw: string | number;
      change_24h_pct: string | number | null;
      reference_price_usd: string | number | null;
      reference_at: string | null;
      fetched_at: string;
      last_price_error_at: string | Date | null;
    }>(
      `SELECT p.price_usd,p.price_zmw,p.change_24h_pct,p.reference_price_usd,
              p.reference_at,p.fetched_at,c.last_price_error_at
       FROM btc_prices p LEFT JOIN price_shield_config c ON c.id=1
       ORDER BY p.fetched_at DESC LIMIT 1`,
    );
    if (!price) {
      return {
        priceUsd: 0, priceZmw: 0, change24hPct: null,
        referencePriceUsd: null, referenceAt: null, cachedAt: null, fresh: false, stale: true,
      };
    }
    const cachedAt = new Date(price.fetched_at);
    const stale = Boolean(price.last_price_error_at) || isBtcPriceStale(price.fetched_at);
    return {
      priceUsd: Number(price.price_usd),
      priceZmw: Number(price.price_zmw),
      change24hPct: price.change_24h_pct == null ? null : Number(price.change_24h_pct),
      referencePriceUsd: price.reference_price_usd == null ? null : Number(price.reference_price_usd),
      referenceAt: price.reference_at,
      cachedAt: price.fetched_at,
      fresh: !stale && Number.isFinite(cachedAt.getTime()) && Date.now() - cachedAt.getTime() < 120_000,
      stale,
    };
  });
