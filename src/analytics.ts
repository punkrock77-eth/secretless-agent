/**
 * Traction analytics: the numbers the hackathon is judged on.
 *
 * Sources (live mode):
 * - `client.getActivityLog()` — every audited call in the organisation,
 *   with the `custom` labels our contract returns (app/op/provider).
 *   Unique `on_behalf_of` DIDs = onboarded users; `act` entries = actions.
 * - `client.getUsage()` — the caller's credit balance and charge history.
 *   Invocation charges for our contract = credits consumed.
 *
 * These summarizers are pure functions so they are unit-tested without a
 * key, and reused for demo-mode data with the same shape.
 */
import type { ActivityEntry, UsagePage } from "@terminal3/t3n-sdk";
import { formatTokens } from "@terminal3/t3n-sdk";

export interface TractionSummary {
  /** Distinct subject DIDs that sealed a key or were acted for. */
  uniqueUsers: number;
  uniqueAgents: number;
  totalActions: number;
  successfulActions: number;
  keysSealed: number;
  actionsByProvider: Record<string, number>;
  firstActionMs: number | null;
  lastActionMs: number | null;
}

export function summarizeActivity(entries: ActivityEntry[]): TractionSummary {
  const ours = entries.filter(
    (e) => e.custom?.app === "secretless-agent" || e.function === "act" || e.function === "store-key",
  );
  const users = new Set<string>();
  const agents = new Set<string>();
  const byProvider: Record<string, number> = {};
  let actions = 0;
  let ok = 0;
  let sealed = 0;
  let first: number | null = null;
  let last: number | null = null;

  for (const e of ours) {
    users.add(e.on_behalf_of);
    if (e.caller_type === "agent") agents.add(e.actor);
    const op = e.custom?.op ?? e.function;
    if (op === "store-key" && e.outcome === "success") sealed += 1;
    if (op === "act") {
      actions += 1;
      if (e.outcome === "success") ok += 1;
      const provider = e.custom?.provider ?? "unknown";
      byProvider[provider] = (byProvider[provider] ?? 0) + 1;
      first = first === null ? e.timestamp_ms : Math.min(first, e.timestamp_ms);
      last = last === null ? e.timestamp_ms : Math.max(last, e.timestamp_ms);
    }
  }

  return {
    uniqueUsers: users.size,
    uniqueAgents: agents.size,
    totalActions: actions,
    successfulActions: ok,
    keysSealed: sealed,
    actionsByProvider: byProvider,
    firstActionMs: first,
    lastActionMs: last,
  };
}

export interface CreditSummary {
  balanceAvailable: string;
  balanceReserved: string;
  /** Sum of invocation charges in this usage page, formatted in credits. */
  invocationCharges: string;
  invocationCount: number;
}

export function summarizeUsage(page: UsagePage, contractTail = "secretless"): CreditSummary {
  let charged = 0;
  let count = 0;
  for (const entry of page.entries) {
    if (entry.kind !== "charge" || entry.reason?.kind !== "invocation") continue;
    if (!entry.reason.script_name.endsWith(`:${contractTail}`)) continue;
    charged += entry.amount;
    count += 1;
  }
  return {
    balanceAvailable: formatTokens(page.balance.available),
    balanceReserved: formatTokens(page.balance.reserved),
    invocationCharges: formatTokens(charged),
    invocationCount: count,
  };
}
