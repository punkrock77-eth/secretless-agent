/**
 * Web demo server. Serves the static UI and a small JSON API.
 *
 * Without T3N_API_KEY it runs in demo mode (mock enclave, clearly
 * labelled in every response and in the UI). With the key it connects
 * to T3N testnet: store/status/forget are self calls as the user,
 * `act` goes through the granted agent when AGENT_API_KEY is set.
 *
 * The user's provider key transits this server exactly once, on
 * store-key, on its way into the enclave. It is never stored, logged,
 * or returned here.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { loadConfig, isLive, missingForLive } from "./config.js";
import { PROVIDERS, providerById } from "./providers.js";
import { MockEnclave } from "./mock.js";
import { agentAct, connect, selfCall, traction, type Session } from "./t3.js";

const cfg = loadConfig();
const mock = new MockEnclave();
let session: Session | null = null;

async function liveSession(): Promise<Session> {
  if (!session) session = await connect(cfg);
  return session;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

async function serveStatic(res: ServerResponse, path: string): Promise<void> {
  const file = path === "/" ? "index.html" : path.slice(1);
  if (file.includes("..")) return json(res, 400, { error: "bad path" });
  try {
    const body = await readFile(join(process.cwd(), "public", file));
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    json(res, 404, { error: "not found" });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (req.method === "GET" && url.pathname === "/api/meta") {
      return json(res, 200, {
        live: isLive(cfg),
        env: cfg.env,
        missing: missingForLive(cfg),
        providers: PROVIDERS,
      });
    }
    if (req.method === "GET" && url.pathname === "/api/status") {
      if (!isLive(cfg)) return json(res, 200, { ...mock.status(), demo: true });
      const s = await liveSession();
      return json(res, 200, await selfCall(cfg, s, "status", {}));
    }
    if (req.method === "GET" && url.pathname === "/api/analytics") {
      if (!isLive(cfg)) {
        return json(res, 200, { traction: mock.traction(), audit: mock.auditLog() });
      }
      const s = await liveSession();
      return json(res, 200, await traction(cfg, s));
    }
    if (req.method === "POST" && url.pathname === "/api/store-key") {
      const body = await readBody(req);
      const provider = String(body.provider ?? "");
      const apiKey = String(body.api_key ?? "");
      if (!isLive(cfg)) return json(res, 200, { ...mock.storeKey(provider, apiKey), demo: true });
      const s = await liveSession();
      return json(res, 200, await selfCall(cfg, s, "store-key", { provider, api_key: apiKey }));
    }
    if (req.method === "POST" && url.pathname === "/api/forget-key") {
      const body = await readBody(req);
      const provider = String(body.provider ?? "");
      if (!isLive(cfg)) return json(res, 200, { ...mock.forgetKey(provider), demo: true });
      const s = await liveSession();
      return json(res, 200, await selfCall(cfg, s, "forget-key", { provider }));
    }
    if (req.method === "POST" && url.pathname === "/api/act") {
      const body = await readBody(req);
      const provider = String(body.provider ?? "groq");
      const prompt = String(body.prompt ?? "");
      const model = body.model ? String(body.model) : providerById(provider)?.defaultModel;
      if (!isLive(cfg)) return json(res, 200, mock.act(provider, prompt));
      const s = await liveSession();
      if (cfg.agentApiKey) return json(res, 200, await agentAct(cfg, s, provider, prompt, model));
      // Fallback before setup: self call. Needs the user's own grant with
      // allowed_hosts; the agent path above is the real product flow.
      return json(res, 200, await selfCall(cfg, s, "act", { provider, prompt, model }));
    }
    if (req.method === "GET") return serveStatic(res, url.pathname);
    return json(res, 404, { error: "not found" });
  } catch (err) {
    return json(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(cfg.port, () => {
  console.log(
    `Secretless Agent on http://localhost:${cfg.port} — ${isLive(cfg) ? `LIVE (${cfg.env})` : "DEMO MODE (no T3N_API_KEY)"}`,
  );
});
