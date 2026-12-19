# Secretless Agent

**Your AI agent uses your API keys without ever seeing them.**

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
  contract id **1321**, private `keys` map with contract-only ACL.
- Organisation DID: `did:t3n:fcda2fdedabada74819834a50b876708305bb923`
- Agent DID: `did:t3n:fdb5a245f05f150be4f2956410585e7e8b2a6f77`
  (funded 300 credits, granted only `act` + the three provider hosts)
- Tenant DID: `did:t3n:d5391e6475b486706ebb4441322aca25eca5ec0a`
- Boundary proven live: the agent calling `store-key` is refused with
  HTTP 403; `status` returns booleans only (no key material).
- `npm run t3:analytics` reads the real activity log and usage:
  uniqueUsers 1 so far, balance ~14,560 credits at last check
  (19 Dec 2026; each session costs a few credits). No provider key is
  sealed yet, so protected `act` actions are still 0 — that is the next
  step, not a hidden gap.

## Providers

| Provider | Host | Default model |
|---|---|---|
| Groq | `api.groq.com` | `llama-3.3-70b-versatile` |
| OpenRouter | `openrouter.ai` | `openai/gpt-4o-mini` |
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

Demo mode (no key needed):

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

# 4. Run the app live, seal a provider key in the UI, ask a question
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
