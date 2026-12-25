# Secretless Agent

**Your AI agent uses your API keys without ever seeing them.**

> **Outcome (honest):** built and verified live on T3N testnet, but
> **not submitted** to the Terminal 3 Build+Scale grant. DoraHacks'
> 3-BUIDL limit for new builders was already filled by earlier entries,
> no exception was granted, and the 24 Dec 2026 deadline passed with
> this repo unsubmitted. The code and testnet proof below are real;
> there is no BUIDL, ranking, or prize claim attached to them.

Every agent framework today asks you to paste your OpenAI / Groq / OpenRouter
key into a `.env` file the agent process can read. One prompt injection, one
leaked log, one compromised tool — and your key is gone.

Secretless Agent removes the key from the agent entirely, using the
[Terminal 3 Agent Developer Kit](https://docs.terminal3.io/developers/adk/overview/what-is-adk)
(T3N confidential compute):

1. **You seal your key** into a TEE contract's private KV map, keyed to your
   DID. Key management is self-only: the contract refuses `store-key` and
   `forget-key` on delegated calls, so an agent can never plant, replace or
   delete a key.
2. **You grant the agent exactly one function** — `act` — and exactly the
   provider hosts it may reach (`allowed_hosts` in the delegation grant).
3. **The agent asks a question.** Inside the enclave, the contract reads your
   sealed key, calls the allowlisted provider with it, and returns only the
   answer text and token counts. Provider error bodies are never echoed; if a
   provider ever returned your key in its answer, the contract refuses to
   pass it on.
4. **Everything is audited and metered.** Each action lands in the
   organisation activity log with contract-supplied labels, emits a
   host-stamped audit event, and consumes T3 credits billed to the agent.

The agent never holds, sees, or can exfiltrate the key. Neither can this
web server, the UI, or the logs.

## Live on T3N testnet (verified 19 Dec 2026)

- Contract: `z:d5391e6475b486706ebb4441322aca25eca5ec0a:secretless`,
  contract id **1444** (v0.1.1, re-registered 25 Dec 2026; v0.1.0 was id 1321), private `keys` map with contract-only ACL.
- Organisation DID: `did:t3n:fcda2fdedabada74819834a50b876708305bb923`
- Agent DID: `did:t3n:fdb5a245f05f150be4f2956410585e7e8b2a6f77`
  (funded 300 credits, granted only `act` + the three provider hosts)
- Tenant DID: `did:t3n:d5391e6475b486706ebb4441322aca25eca5ec0a`
- Boundary proven live: the agent calling `store-key` is refused with
  HTTP 403; `status` returns booleans only (no key material).
- **Live `act` verified 19 Dec 2026**: an OpenRouter key sealed via
  self-only `store-key`, then the granted agent answered through it
  (`nvidia/nemotron-3.5-lightning:free`, real answer + token counts,
  `key_seen_by_agent: false`). One integration lesson, proven the hard
  way: an org-owned agent needs BOTH the member delegation grant AND an
  org egress entry (`setAgentEgress`) — without the egress entry the
  node resolves deny-all outbound HTTP and `act` fails.
- `npm run t3:analytics` reads the real activity log and usage. At last
  export (25 Dec 2026 evening): uniqueUsers 1, uniqueAgents 1,
  keysSealed 1, totalActions 44, successfulActions 11 (failures include
  our own egress, free-model and credit debugging, counted honestly),
  org balance ~7,710 testnet credits. Traction is small and real — no
  fake DIDs, no loops.
- Demo video (75s, live terminal output):
  [docs/demo/secretless-agent-demo.mp4](docs/demo/secretless-agent-demo.mp4)

## Hubal scan on the sealed-key path (25 Dec 2026)

`npm run hubal` runs a real agent task end to end: it reads 50 live
Polymarket + 50 live Kalshi markets from public APIs (read-only, no
orders), picks the favourites in the 79-97% implied-probability band,
and sends only venues and prices to the granted agent, which reviews
them through the sealed OpenRouter key (`key_seen_by_agent: false`).
Market titles never leave the local machine. Full transcript:
[docs/hubal-trial-2026-12-25.txt](docs/hubal-trial-2026-12-25.txt).

Two integration lessons from that run, both proven live:

- The contract's `max_tokens` was 512; the default free model spends
  400-1500 tokens reasoning before answering, so open-ended prompts
  failed inside the enclave. Raised to 2048 and re-registered as
  contract v0.1.1 (id 1444); the sealed key survived in the same
  private map, and `store-key` from the agent is still refused (403).
- Agent credits drain per `act` call. `npm run t3:fund -- 2000` tops
  the agent up from the org testnet balance when
  `insufficient_credit` appears.

Hubal itself (calibration backtests, honest limits):
https://github.com/punkrock77-eth/hubal-agent — the band is a
calibration check, not a proven edge, and the scan list is not a
trading signal.

**Try it yourself:** [docs/TRIAL.md](docs/TRIAL.md) — scan-only with no
key at all, demo mode, or live testnet with your own free-tier key.

## Providers

| Provider | Host | Default model |
|---|---|---|
| Groq | `api.groq.com` | `llama-3.3-70b-versatile` |
| OpenRouter | `openrouter.ai` | `nvidia/nemotron-3.5-lightning:free` |
| OpenAI | `api.openai.com` | `gpt-4o-mini` |

Adding a provider means adding it to `contract/src/logic.rs` and
`src/providers.ts`, then re-granting the agent with the new host.

## Architecture

```
Browser UI ──► Node server ──► T3N testnet
                 │               ├─ z:<tid>:secretless  (Rust/WASM TEE contract)
                 │               │    ├─ store-key / forget-key  (self only)
                 │               │    ├─ act                     (granted to agent)
                 │               │    └─ status                  (booleans only)
                 │               ├─ z:<tid>:keys  (private map, contract-only ACL)
                 │               └─ agent DID ──invoke(act, pii_did=user)──► contract
                 │                                                            │ https, sealed key
                 └─ demo mode (no key): in-memory mock enclave              ▼
                                                              Groq / OpenRouter / OpenAI
```

- `contract/` — Rust/WASM TEE contract, adapted from Terminal 3's
  [agent-vault-starter](https://github.com/Terminal-3/agent-vault-starter)
  (Apache-2.0, see [NOTICE](NOTICE)). Pure logic in `src/logic.rs` is
  unit-tested natively; host calls live in `src/lib.rs`.
- `src/t3.ts` — live SDK integration (`@terminal3/t3n-sdk`): authenticate,
  register contract, create map/org/agent, fund, grant, invoke, analytics.
- `src/analytics.ts` — traction summarizers over `getActivityLog()` and
  `getUsage()`: unique DIDs, protected actions, credits consumed.
- `src/mock.ts` — demo-mode enclave with the same contract, used only when
  no `T3N_API_KEY` is configured. Clearly labelled; stores only a hash.
- `public/` — the web UI (no build step).

## Run it

Demo mode (no key needed). Note the order of proof: the web UI's first
screen asks you to paste a provider key, so judge the claim from the
demo video and the live testnet evidence above first — only seal a key
(free-tier, low balance) after that, and never a production key:

```bash
npm install
npm run dev          # http://localhost:8787 — DEMO MODE banner shown
npm test             # TypeScript unit tests
npm run typecheck
```

Live mode on T3N testnet:

```bash
# 1. Claim a developer key + test credits (self-serve, Google login, shown once):
#    https://docs.terminal3.io/developers/adk/get-started/prerequisites/request-test-tokens
cp .env.example .env   # put T3N_API_KEY in .env, never commit it

# 2. Build the TEE contract
rustup target add wasm32-wasip2
npm run contract:test
npm run contract:build

# 3. Register contract, create map/org/agent, fund agent, grant `act`
npm run t3:setup       # prints ORG_DID / AGENT_DID / AGENT_API_KEY / CONTRACT_ID for .env

# 4. Seal a provider key (self-only; value read from .env, never printed),
#    then ask a question through the granted agent
#    (put OPENROUTER_API_KEY=... in .env first)
npm run t3:seal -- openrouter
npm run t3:status
npm run t3:act -- openrouter "Explain in one sentence: an AI agent that can use an API key without ever seeing it."
npm run t3:try-store-key   # boundary proof: agent store-key -> HTTP 403

# Or run the web UI live and seal/ask there
npm run dev

# Traction proof at any time:
npm run t3:analytics
```

## Security notes

- The sealed key exists in plaintext only inside the enclave during an
  `act` call. It is never logged, returned, or included in audit events
  (audit events carry action/provider/outcome only).
- Egress is authorized by the **user's grant**, not the contract: remove a
  host from `allowed_hosts` and the contract cannot reach it, whatever the
  code says. Grants expire after 90 days by default and can be revoked.
- The `keys` map is private with readers/writers restricted to this
  contract's id. As with any tenant map, the tenant owner retains
  control-plane access — see Terminal 3's storage access model docs.
- This is a testnet hackathon build. Do not seal a production key with a
  large balance until you have reviewed the contract and grant scope.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
