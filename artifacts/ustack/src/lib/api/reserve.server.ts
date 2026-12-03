import { createReserveClient } from "@workspace/payment-safety";
import { getServerConfig } from "../config.server.ts";
import * as store from "../db/index.server.ts";
const client = () => createReserveClient(getServerConfig(), store);
export const getReserveBalance = () => client().getReserveBalance();
export const getMainBalance = () => client().getMainBalance();
export const transferReserveToMain = (amount: number, reason: string, id?: string, zmw?: number | null, usd?: number | null) =>
  client().transferReserveToMain(amount, reason, id, zmw, usd);
export const transferMainToReserve = (amount: number, reason: string, id?: string, zmw?: number | null, usd?: number | null) =>
  client().transferMainToReserve(amount, reason, id, zmw, usd);
