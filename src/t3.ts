/**
 * Live Terminal 3 integration. Every function here needs T3N_API_KEY
 * (the claimed developer key) — that is the one integration point still
 * blocked; see PLAN.md. Shapes follow docs.terminal3.io (Quickstart,
 * walkthrough, seed-api-key, outbound-http-auth-by-user) and were checked
 * against @terminal3/t3n-sdk 5.49.0 type definitions.
 */
import {
  SessionOrgDataClient,
  T3nClient,
  TenantClient,
  createEthAuthInput,
  eth_get_address,
  fanOutGrant,
  getContractVersion,
  getNodeUrl,
  invoke,
  loadWasmComponent,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  toBaseUnits,
  type BoundGrant,
} from "@terminal3/t3n-sdk";
import type { Config } from "./config.js";
import { ALLOWED_HOSTS } from "./providers.js";
import { summarizeActivity, summarizeUsage, type CreditSummary, type TractionSummary } from "./analytics.js";

export interface Session {
  client: T3nClient;
  tenant: TenantClient;
  tenantDid: string;
  contractName: string;
}

function requireKey(cfg: Config): string {
  if (!cfg.t3nApiKey) {
    throw new Error(
      "T3N_API_KEY is not set. Claim a key first (self-serve, Google login, shown once) — see PLAN.md.",
    );
  }
  return cfg.t3nApiKey;
}

/** Authenticate as the developer/tenant and build the TenantClient. */
export async function connect(cfg: Config): Promise<Session> {
  const apiKey = requireKey(cfg);
  setEnvironment(cfg.env);
  const wasmComponent = await loadWasmComponent();
  const address = eth_get_address(apiKey);
  const client = new T3nClient({
    trustAnchor: await resolveTrustAnchor(cfg.env),
    wasmComponent,
    handlers: { EthSign: metamask_sign(address, undefined, apiKey) },
  });
  await client.handshake();
  const did = await client.authenticate(createEthAuthInput(address));
  const tenantDid = did.value;
  const tenant = new TenantClient({ t3n: client, baseUrl: getNodeUrl(), tenantDid });
  await tenant.tenant.me();
  const tenantId = tenantDid.slice("did:t3n:".length);
  return { client, tenant, tenantDid, contractName: `z:${tenantId}:${cfg.contractTail}` };
}

async function contractVersion(cfg: Config, session: Session): Promise<string> {
  return getContractVersion(getNodeUrl(), session.contractName).catch(() => cfg.contractVersion);
}

/** Self call as the user: seal / inspect / delete their own key. */
export async function selfCall<T>(
  cfg: Config,
  session: Session,
  functionName: "store-key" | "status" | "forget-key" | "act",
  input: unknown,
): Promise<T> {
  return session.client.executeAndDecode<T>({
    contract_id: session.contractName,
    contract_version: await contractVersion(cfg, session),
    function_name: functionName,
    input,
  });
}

/**
 * The agent act: one stateless invoke with the agent's API key, naming
 * the user it acts for. The node charges the agent's balance; the
 * contract reads the user's sealed key inside the enclave.
 */
export async function agentAct<T>(
  cfg: Config,
  session: Session,
  provider: string,
  prompt: string,
  model?: string,
): Promise<T> {
  if (!cfg.agentApiKey) throw new Error("AGENT_API_KEY is not set (run npm run t3:setup)");
  const userDid = cfg.userDid ?? session.tenantDid;
  return invoke<T>({
    baseUrl: getNodeUrl(),
    apiKey: cfg.agentApiKey,
    request: {
      contract_id: session.contractName,
      contract_version: await contractVersion(cfg, session),
      function_name: "act",
      pii_did: userDid,
      input: { provider, prompt, ...(model ? { model } : {}) },
    },
  });
}

/** Boundary check: the agent must be refused `store-key` (never granted). */
export async function agentTryStoreKey(cfg: Config, session: Session): Promise<string> {
  if (!cfg.agentApiKey) throw new Error("AGENT_API_KEY is not set (run npm run t3:setup)");
  try {
    await invoke({
      baseUrl: getNodeUrl(),
      apiKey: cfg.agentApiKey,
      request: {
        contract_id: session.contractName,
        contract_version: await contractVersion(cfg, session),
        function_name: "store-key",
        pii_did: cfg.userDid ?? session.tenantDid,
        input: { provider: "groq", api_key: "boundary-check-not-a-real-key" },
      },
    });
    return "unexpected: store-key succeeded";
  } catch (err) {
    return `store-key refused, as expected: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/**
 * Grant the agent exactly one function (`act`) and exactly the provider
 * hosts. Key management stays ungranted, and the contract itself also
 * refuses it on delegated calls — defence in depth.
 */
export async function grantAgent(cfg: Config, session: Session): Promise<void> {
  if (!cfg.agentDid) throw new Error("AGENT_DID is not set (run npm run t3:setup)");
  if (!cfg.orgDid) throw new Error("ORG_DID is not set (run npm run t3:setup)");
  await session.client.updateMemberDelegation(
    fanOutGrant<BoundGrant>(
      {
        grantee: cfg.agentDid,
        contract_id: session.contractName,
        scopes: [],
        allowed_hosts: ALLOWED_HOSTS,
      },
      ["act"],
    ),
  );
  // An org-owned agent ALSO needs an org egress entry: without it the node
  // resolves deny-all outbound HTTP for the contract, whatever the member
  // delegation says (proven live 19 Dec: act failed HTTP 400 until this
  // was set). Egress only — it confers no data authority.
  const orgData = new SessionOrgDataClient(session.client, getNodeUrl());
  await orgData.setAgentEgress({
    orgDid: cfg.orgDid,
    agentDid: cfg.agentDid,
    contractId: session.contractName,
    allowedHosts: ALLOWED_HOSTS,
    functions: ["act"],
  });
}

/** Top up the existing agent from the org's testnet credit balance. */
export async function fundExistingAgent(cfg: Config, session: Session, credits = 300): Promise<void> {
  if (!cfg.agentDid) throw new Error("AGENT_DID is not set (run npm run t3:setup)");
  await session.client.fundAgent(cfg.agentDid, toBaseUnits(credits));
}

export interface SetupResult {
  tenantDid: string;
  contractName: string;
  contractId: number;
  orgDid: string;
  agentDid: string;
  /** Shown once by the platform. Print to the operator, never log to a file. */
  agentApiKey: string;
}

/**
 * One-time live setup, in docs order: register the WASM contract, create
 * the private `keys` map for it, create the organisation + agent, fund
 * the agent, grant it `act`. Guarded by env vars so re-runs do not mint
 * duplicate organisations/agents.
 */
export async function setup(cfg: Config, wasm: Buffer, fundCredits = 300): Promise<SetupResult> {
  const session = await connect(cfg);
  const { client, tenant } = session;

  const registered = await tenant.contracts.register({
    tail: cfg.contractTail,
    version: cfg.contractVersion,
    wasm,
  });
  const contractId = registered.contract_id;

  const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
  try {
    await tenant.maps.create({ tail: "keys", visibility: "private", ...acl });
  } catch (err) {
    if (!/already.?exists/i.test(String((err as Error).message))) throw err;
    await tenant.maps.update("keys", acl);
  }

  let orgDid = cfg.orgDid;
  if (!orgDid) {
    orgDid = (await client.createOrganisation("Secretless Agent")).value;
  }

  let agentDid = cfg.agentDid;
  let agentApiKey = cfg.agentApiKey ?? "";
  if (!agentDid) {
    const agent = await client.createAgent(orgDid, "Secretless Agent");
    agentDid = agent.agentDid.value;
    agentApiKey = agent.apiKey;
  }
  await client.fundAgent(agentDid, toBaseUnits(fundCredits));

  const withAgent: Config = { ...cfg, orgDid, agentDid, agentApiKey };
  await grantAgent(withAgent, session);

  return {
    tenantDid: session.tenantDid,
    contractName: session.contractName,
    contractId,
    orgDid,
    agentDid,
    agentApiKey,
  };
}

/** Traction proof: activity log (unique DIDs, actions) + credit usage. */
export async function traction(
  cfg: Config,
  session: Session,
): Promise<{ activity: TractionSummary; credits: CreditSummary; activityError?: string }> {
  const entries = [];
  let activityError: string | undefined;
  let beforeSeq: number | undefined;
  // Page until next_seq is null; short pages are normal (node scan cap).
  // getActivityLog has no org scope parameter: a caller in 2+ organisations
  // is refused as ambiguous. Surface that instead of failing analytics.
  try {
    for (let page = 0; page < 20; page++) {
      const report = await session.client.getActivityLog({
        limit: 200,
        ...(beforeSeq !== undefined ? { before_seq: beforeSeq } : {}),
      });
      entries.push(...report.entries);
      if (report.next_seq === null) break;
      beforeSeq = report.next_seq;
    }
  } catch (err) {
    activityError = err instanceof Error ? err.message : String(err);
  }
  const usage = await session.client.getUsage({ limit: 200, kinds: ["charge"] });
  return {
    activity: summarizeActivity(entries),
    credits: summarizeUsage(usage, cfg.contractTail),
    ...(activityError ? { activityError } : {}),
  };
}
