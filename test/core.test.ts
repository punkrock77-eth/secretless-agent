import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_HOSTS, PROVIDERS, providerById, validateApiKey, validatePrompt } from "../src/providers.js";
import { loadConfig, missingForLive } from "../src/config.js";
import { MockEnclave } from "../src/mock.js";
import { summarizeActivity, summarizeUsage } from "../src/analytics.js";
import type { ActivityEntry, UsagePage } from "@terminal3/t3n-sdk";

test("providers are allowlisted with unique hosts", () => {
  assert.equal(new Set(ALLOWED_HOSTS).size, PROVIDERS.length);
  assert.equal(providerById("groq")?.host, "api.groq.com");
  assert.equal(providerById("nope"), undefined);
});

test("key and prompt validation", () => {
  assert.equal(validateApiKey("gsk_test123456"), null);
  assert.match(validateApiKey("short")!, /8\.\.512/);
  assert.match(validateApiKey("has space here")!, /whitespace/);
  assert.equal(validatePrompt("hello"), null);
  assert.match(validatePrompt("   ")!, /empty/);
});

test("config defaults to demo mode and names what is missing", () => {
  const cfg = loadConfig({});
  assert.equal(cfg.t3nApiKey, undefined);
  assert.equal(cfg.env, "testnet");
  assert.ok(missingForLive(cfg).some((m) => m.startsWith("T3N_API_KEY")));
  assert.throws(() => loadConfig({ T3_ENV: "mainnet" }), /sandbox\|testnet\|production/);
});

test("mock enclave never returns the sealed key", () => {
  const mock = new MockEnclave();
  const secret = "gsk_super_secret_value_123";
  mock.storeKey("groq", secret);
  assert.deepEqual(mock.status().providers, { groq: true, openrouter: false, openai: false });
  const result = mock.act("groq", "hello");
  assert.equal(result.key_seen_by_agent, false);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.ok(!JSON.stringify(mock.auditLog()).includes(secret));
  assert.ok(!JSON.stringify(mock.traction()).includes(secret));
  assert.equal(mock.traction().totalActions, 1);
  assert.equal(mock.traction().creditsConsumed, 1);
  assert.throws(() => mock.act("openai", "hello"), /no sealed key/);
  assert.equal(mock.forgetKey("groq").deleted, true);
  assert.throws(() => mock.act("groq", "hello"), /no sealed key/);
});

function entry(partial: Partial<ActivityEntry>): ActivityEntry {
  return {
    seq_no: 1,
    hash: "0".repeat(64),
    timestamp_ms: 1000,
    caller_type: "agent",
    actor: "did:t3n:agent",
    on_behalf_of: "did:t3n:user1",
    org: "did:t3n:org",
    contract: "z:tid:secretless",
    function: "act",
    outcome: "success",
    custom: { app: "secretless-agent", op: "act", provider: "groq" },
    ...partial,
  };
}

test("traction summary counts unique DIDs, actions and providers", () => {
  const summary = summarizeActivity([
    entry({ seq_no: 1, function: "store-key", custom: { app: "secretless-agent", op: "store-key", provider: "groq" } }),
    entry({ seq_no: 2, timestamp_ms: 2000 }),
    entry({ seq_no: 3, timestamp_ms: 3000, on_behalf_of: "did:t3n:user2", custom: { app: "secretless-agent", op: "act", provider: "openai" } }),
    entry({ seq_no: 4, outcome: "error" }),
    entry({ seq_no: 5, function: "unrelated", custom: { app: "other", op: "act" } }),
  ]);
  assert.equal(summary.uniqueUsers, 2);
  assert.equal(summary.uniqueAgents, 1);
  assert.equal(summary.totalActions, 3);
  assert.equal(summary.successfulActions, 2);
  assert.equal(summary.keysSealed, 1);
  assert.deepEqual(summary.actionsByProvider, { groq: 2, openai: 1 });
  assert.equal(summary.firstActionMs, 1000);
  assert.equal(summary.lastActionMs, 3000);
});

test("credit summary sums only our contract's invocation charges", () => {
  const page: UsagePage = {
    balance: { available: 19_000_000, reserved: 0, last_settled_seq_no: 9, version: 1, credit_exhausted: false },
    entries: [
      { seq_no: 9, kind: "charge", amount: 2_000_000, timestamp_ms: 1, direction: "out",
        reason: { kind: "invocation", script_name: "z:tid:secretless", function: "act", fuel_consumed: 1, fuel_tokens: 1, host_call_count: 1, host_call_tokens: 1 } },
      { seq_no: 8, kind: "charge", amount: 5_000_000, timestamp_ms: 1, direction: "out",
        reason: { kind: "invocation", script_name: "z:tid:other", function: "act", fuel_consumed: 1, fuel_tokens: 1, host_call_count: 1, host_call_tokens: 1 } },
      { seq_no: 7, kind: "mint", amount: 20_000_000_000, timestamp_ms: 1, direction: "in" },
    ],
    next_cursor: null,
  };
  const summary = summarizeUsage(page);
  assert.equal(summary.invocationCount, 1);
  assert.equal(summary.invocationCharges, "2");
  assert.equal(summary.balanceAvailable, "19");
});

import { bandFavourites, buildHubalPrompt } from "../src/hubal.js";

test("hubal band picks only 79-97% favourites, most liquid first", () => {
  const picks = bandFavourites([
    { venue: "polymarket", title: "A", favourite: 0.85, side: "YES", liquidity: 10 },
    { venue: "kalshi", title: "B", favourite: 0.5, side: "YES", liquidity: 999 },
    { venue: "polymarket", title: "C", favourite: 0.99, side: "NO", liquidity: 999 },
    { venue: "kalshi", title: "D", favourite: 0.97, side: "NO", liquidity: 50 },
  ]);
  assert.deepEqual(picks.map((p) => p.title), ["D", "A"]);
  const prompt = buildHubalPrompt(picks, 100);
  assert.match(prompt, /Scan of 100 live markets/);
  assert.match(prompt, /97\.0%/);
});
