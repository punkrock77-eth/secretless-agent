/**
 * Operator CLI for the live flow. Every command needs T3N_API_KEY.
 *
 *   npm run t3:setup      register contract, create map/org/agent, fund, grant
 *   npm run t3:grant      re-grant the agent `act` + provider hosts
 *   npm run t3:act -- groq "your prompt"
 *   npm run t3:analytics  traction summary (unique DIDs, actions, credits)
 */
import { readFile, writeFile } from "node:fs/promises";
import { loadConfig, missingForLive } from "./config.js";
import { agentAct, agentTryStoreKey, connect, grantAgent, selfCall, setup, traction } from "./t3.js";
import { providerById } from "./providers.js";

const WASM_PATH =
  process.env.WASM_PATH ??
  "contract/target/wasm32-wasip2/release/secretless_agent_contract.wasm";

/** Merge updates into .env (mode 600). Secret values are never printed. */
async function saveEnv(updates: Record<string, string>): Promise<void> {
  let lines: string[] = [];
  try {
    lines = (await readFile(".env", "utf8")).split("\n").filter(Boolean);
  } catch {}
  for (const [k, v] of Object.entries(updates)) {
    const i = lines.findIndex((l) => l.startsWith(k + "="));
    if (i >= 0) lines[i] = `${k}=${v}`;
    else lines.push(`${k}=${v}`);
  }
  await writeFile(".env", lines.join("\n") + "\n", { mode: 0o600 });
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {}
  const cfg = loadConfig();
  const command = process.argv[2];

  if (!cfg.t3nApiKey) {
    console.error("T3N_API_KEY is not set — live commands are blocked on the claimed key.");
    console.error(`Missing: ${missingForLive(cfg).join("; ")}`);
    console.error("Claim first (self-serve, Google login, key shown once), then see PLAN.md.");
    process.exit(1);
  }

  switch (command) {
    case "setup": {
      const wasm = await readFile(WASM_PATH).catch(() => {
        throw new Error(`WASM not found at ${WASM_PATH} — run npm run contract:build first`);
      });
      const result = await setup(cfg, wasm);
      await saveEnv({
        ORG_DID: result.orgDid,
        AGENT_DID: result.agentDid,
        AGENT_API_KEY: result.agentApiKey,
        CONTRACT_ID: String(result.contractId),
        USER_DID: result.tenantDid,
      });
      console.log(`Registered ${result.contractName} (contract id ${result.contractId})`);
      console.log(`ORG_DID=${result.orgDid}`);
      console.log(`AGENT_DID=${result.agentDid}`);
      console.log("AGENT_API_KEY saved to .env (not printed)");
      console.log(`CONTRACT_ID=${result.contractId}`);
      console.log(`USER_DID=${result.tenantDid}`);
      break;
    }
    case "grant": {
      const session = await connect(cfg);
      await grantAgent(cfg, session);
      console.log(`Granted ${cfg.agentDid} -> ${session.contractName}:act`);
      break;
    }
    case "seal": {
      // Seal a provider key from the environment (e.g. OPENROUTER_API_KEY
      // in .env) via the self-only store-key call. Value never printed.
      const provider = process.argv[3] ?? "openrouter";
      const envName = `${provider.toUpperCase()}_API_KEY`;
      const apiKey = process.env[envName];
      if (!apiKey) {
        console.error(`${envName} is not set in .env — nothing sealed.`);
        process.exit(1);
      }
      const session = await connect(cfg);
      const result = await selfCall(cfg, session, "store-key", { provider, api_key: apiKey });
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    case "act": {
      const provider = process.argv[3] ?? "groq";
      const prompt = process.argv.slice(4).join(" ") || "Say hello in one sentence.";
      const model = process.env.MODEL || providerById(provider)?.defaultModel;
      const session = await connect(cfg);
      const result = await agentAct(cfg, session, provider, prompt, model);
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    case "status": {
      const session = await connect(cfg);
      console.log(JSON.stringify(await selfCall(cfg, session, "status", {}), null, 2));
      break;
    }
    case "try-store-key": {
      const session = await connect(cfg);
      console.log(await agentTryStoreKey(cfg, session));
      break;
    }
    case "analytics": {
      const session = await connect(cfg);
      console.log(JSON.stringify(await traction(cfg, session), null, 2));
      break;
    }
    default:
      console.error("Usage: cli.ts <setup|grant|act|analytics>");
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  const e = err as { status?: unknown; reason?: unknown; requestId?: unknown; code?: unknown };
  if (e.status !== undefined) console.error(`status: ${String(e.status)}`);
  if (e.reason !== undefined) console.error(`reason: ${String(e.reason)}`);
  if (e.requestId !== undefined) console.error(`request_id: ${String(e.requestId)}`);
  if (e.code !== undefined) console.error(`code: ${String(e.code)}`);
  process.exit(1);
});
