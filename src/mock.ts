/**
 * Demo mode: an in-memory stand-in for the TEE, used only when no
 * T3N_API_KEY is configured. It mirrors the contract's contract:
 * keys are stored server-side, never returned, never logged; `act`
 * returns a canned answer instead of calling the provider (so a demo
 * key never leaves this process). Every response is labelled demo.
 *
 * This exists so the UI, the video flow and the analytics shape can be
 * built and shown before the claim key exists. It is NOT the product:
 * live mode replaces every method here with a T3N call (see t3.ts).
 */
import { createHash } from "node:crypto";
import { providerById, validateApiKey, validatePrompt } from "./providers.js";

export interface AuditEntry {
  seq: number;
  atMs: number;
  actor: string;
  onBehalfOf: string;
  op: "store-key" | "act" | "forget-key" | "status";
  provider?: string;
  outcome: "success" | "error";
}

export const DEMO_USER_DID = "did:t3n:demo-user";
export const DEMO_AGENT_DID = "did:t3n:demo-agent";
/** Simulated credit cost of one protected action in demo mode. */
export const DEMO_CREDITS_PER_ACTION = 1;

export class MockEnclave {
  /** provider id -> sha256 of the sealed key. Even demo mode keeps no plaintext. */
  private sealed = new Map<string, string>();
  private audit: AuditEntry[] = [];
  private seq = 0;
  creditsConsumed = 0;

  private log(op: AuditEntry["op"], outcome: AuditEntry["outcome"], provider?: string): void {
    this.audit.push({
      seq: ++this.seq,
      atMs: Date.now(),
      actor: op === "act" ? DEMO_AGENT_DID : DEMO_USER_DID,
      onBehalfOf: DEMO_USER_DID,
      op,
      provider,
      outcome,
    });
  }

  storeKey(providerId: string, apiKey: string): { stored: true; provider: string } {
    const provider = providerById(providerId);
    if (!provider) throw new Error(`unknown provider ${providerId}`);
    const problem = validateApiKey(apiKey);
    if (problem) throw new Error(problem);
    this.sealed.set(providerId, createHash("sha256").update(apiKey).digest("hex"));
    this.log("store-key", "success", providerId);
    return { stored: true, provider: providerId };
  }

  status(): { providers: Record<string, boolean> } {
    const providers: Record<string, boolean> = {};
    for (const id of ["groq", "openrouter", "openai"]) providers[id] = this.sealed.has(id);
    this.log("status", "success");
    return { providers };
  }

  act(providerId: string, prompt: string): {
    answer: string;
    provider: string;
    model: string;
    key_seen_by_agent: false;
    demo: true;
  } {
    const provider = providerById(providerId);
    if (!provider) throw new Error(`unknown provider ${providerId}`);
    const problem = validatePrompt(prompt);
    if (problem) throw new Error(problem);
    if (!this.sealed.has(providerId)) {
      this.log("act", "error", providerId);
      throw new Error(`no sealed key for provider ${providerId}`);
    }
    this.creditsConsumed += DEMO_CREDITS_PER_ACTION;
    this.log("act", "success", providerId);
    return {
      answer:
        `[demo mode] In live mode the TEE contract would call ${provider.label} ` +
        `(${provider.defaultModel}) with your sealed key and return only the answer. ` +
        `Your key was not shown to the agent, the UI, or this log.`,
      provider: providerId,
      model: provider.defaultModel,
      key_seen_by_agent: false,
      demo: true,
    };
  }

  forgetKey(providerId: string): { deleted: boolean; provider: string } {
    if (!providerById(providerId)) throw new Error(`unknown provider ${providerId}`);
    const deleted = this.sealed.delete(providerId);
    this.log("forget-key", "success", providerId);
    return { deleted, provider: providerId };
  }

  auditLog(): AuditEntry[] {
    return [...this.audit].reverse();
  }

  traction(): {
    uniqueUsers: number;
    uniqueAgents: number;
    totalActions: number;
    successfulActions: number;
    keysSealed: number;
    creditsConsumed: number;
    demo: true;
  } {
    const acts = this.audit.filter((e) => e.op === "act");
    return {
      uniqueUsers: this.audit.length ? 1 : 0,
      uniqueAgents: acts.length ? 1 : 0,
      totalActions: acts.length,
      successfulActions: acts.filter((e) => e.outcome === "success").length,
      keysSealed: this.audit.filter((e) => e.op === "store-key" && e.outcome === "success").length,
      creditsConsumed: this.creditsConsumed,
      demo: true,
    };
  }
}
