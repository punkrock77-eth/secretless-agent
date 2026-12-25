# Try it yourself

Three levels, cheapest first. Nothing here needs a production key, and
the first level needs no key at all.

## 1. Scan only (no Terminal 3 key, ~2 minutes)

```bash
git clone https://github.com/punkrock77-eth/secretless-agent
cd secretless-agent
npm install
npm run hubal
```

This reads 50 live Polymarket + 50 live Kalshi markets from their public
APIs, lists the favourites in the 79-97% implied-probability band, and
prints the exact prompt that would be sent to the sealed-key agent.
Without a `T3N_API_KEY` it stops there and says so. No orders, no
accounts, read-only.

## 2. Demo mode (no key, mock enclave)

```bash
npm run dev    # http://localhost:8787, DEMO MODE banner shown
npm test       # 7 unit tests
```

The mock enclave has the same interface as the contract and stores only
a hash of whatever you paste. It proves the flow shape, not the TEE.

## 3. Live on T3N testnet (your own keys, testnet credits)

1. Claim a developer key + test credits (self-serve, Google login, shown
   once): https://docs.terminal3.io/developers/adk/get-started/prerequisites/request-test-tokens
2. `cp .env.example .env` and put `T3N_API_KEY` in `.env`. Never commit it.
3. Build the contract: `rustup target add wasm32-wasip2`, then
   `npm run contract:test && npm run contract:build`
   (cargo lives in `~/.cargo/bin` on many machines; add it to PATH).
4. `npm run t3:setup` — registers the contract, creates the private
   `keys` map, org and agent, funds the agent, grants only `act` plus
   the provider hosts. Re-running setup re-registers the contract and
   re-grants; it does not mint a second org or agent.
5. Seal a free-tier, low-balance provider key (never a production key):
   put `OPENROUTER_API_KEY=...` in `.env`, then `npm run t3:seal -- openrouter`
6. `npm run hubal` — the scan review now goes through the sealed-key
   `act` path. `key_seen_by_agent: false` in the output is the point.
7. Prove the boundary: `npm run t3:try-store-key` must be refused (403).
8. `npm run t3:analytics` — your own traction numbers from the activity
   log. If the agent runs out of credits (`insufficient_credit`),
   `npm run t3:fund -- 2000` tops it up from your org testnet balance.

## Honest limits

- Testnet only, unaudited. Do not seal a production key with a balance
  you care about.
- The default free model (`nvidia/nemotron-3.5-lightning:free`) spends
  400-1500 tokens reasoning before answering and fails intermittently;
  the contract's `max_tokens` is 2048 for that reason, and `npm run
  hubal` retries once, labelled. A paid model would be steadier; that
  is your spend decision, not a requirement.
- Hubal's 79-97% band is a calibration check, not a proven edge.
  Backtests: https://github.com/punkrock77-eth/hubal-agent — market
  prices in the band are already close to realised win rates. The scan
  list is not a trading signal.
- Traction so far is one user (the builder). No fake DIDs, no loops.
