/**
 * Configuration from the environment. Nothing here has a secret default:
 * without T3N_API_KEY the app runs in clearly-labelled demo mode.
 *
 * INTEGRATION POINT (blocked on the claimed key): T3N_API_KEY comes from
 * the self-serve claim page (Google login, shown once). See PLAN.md.
 */
export interface Config {
  env: "sandbox" | "testnet" | "production";
  /** Developer/tenant key from the claim page. Undefined = demo mode. */
  t3nApiKey?: string;
  /** Organisation DID, created once by `npm run t3:setup`. */
  orgDid?: string;
  /** The agent's DID and its one-time API key, from setup. */
  agentDid?: string;
  agentApiKey?: string;
  /** The subject user's DID the agent acts for (the demo user). */
  userDid?: string;
  /** Numeric contract id returned by registration (shown only there). */
  contractId?: string;
  contractTail: string;
  contractVersion: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const t3Env = env.T3_ENV ?? "testnet";
  if (t3Env !== "sandbox" && t3Env !== "testnet" && t3Env !== "production") {
    throw new Error(`T3_ENV must be sandbox|testnet|production, got ${t3Env}`);
  }
  return {
    env: t3Env,
    t3nApiKey: env.T3N_API_KEY || undefined,
    orgDid: env.ORG_DID || undefined,
    agentDid: env.AGENT_DID || undefined,
    agentApiKey: env.AGENT_API_KEY || undefined,
    userDid: env.USER_DID || undefined,
    contractId: env.CONTRACT_ID || undefined,
    contractTail: env.CONTRACT_TAIL ?? "secretless",
    contractVersion: env.CONTRACT_VERSION ?? "0.1.0",
    port: Number(env.PORT ?? 8787),
  };
}

export function isLive(cfg: Config): boolean {
  return Boolean(cfg.t3nApiKey);
}

/** What is still missing before the live testnet flow can run. */
export function missingForLive(cfg: Config): string[] {
  const missing: string[] = [];
  if (!cfg.t3nApiKey) missing.push("T3N_API_KEY (claim page, Google login)");
  if (!cfg.orgDid) missing.push("ORG_DID (npm run t3:setup)");
  if (!cfg.agentDid || !cfg.agentApiKey) missing.push("AGENT_DID + AGENT_API_KEY (npm run t3:setup)");
  if (!cfg.contractId) missing.push("CONTRACT_ID (npm run t3:setup, after contract:build)");
  return missing;
}
