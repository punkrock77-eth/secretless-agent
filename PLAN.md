# Secretless Agent — plan to submission (closed unsubmitted)

Hackathon: **Terminal 3 Build+Scale Agent Micro Grant** (DoraHacks)
Deadline was **24 Dec 2026, 22:59 WIB**. Submit would have been public
GitHub repo + demo video. Judging was **traction 80%** (T3 credits
consumed across unique DIDs + analytics proof) / **visibility 20%**
(social content tagging @terminal3io, developer Telegram, follow on X).
Top 2 builders were to share the $1,800 pool; 236 hackers registered as
of 19 Dec. Registration was done (builder punkrock77).

**Outcome:** never submitted. DoraHacks' 3-BUIDL limit for new builders
was already filled by earlier entries, no exception was granted, and
the deadline passed. Everything below is the historical plan and the
real testnet work it produced — read future-tense steps as what was
intended at the time, not as pending work.

## Status (19 Dec)

Done, no key required:

- [x] Contract adapted from agent-vault-starter: `store-key` / `act` /
      `status` / `forget-key`, provider allowlist (Groq/OpenRouter/OpenAI),
      self-only key management, error-body non-echo, echoed-key refusal,
      audit events, `custom` activity labels.
- [x] TypeScript app: `@terminal3/t3n-sdk` 5.49.0 integration (connect,
      register, map, org, agent, fund, grant, invoke, analytics), web UI,
      demo mode with the same contract shape.
- [x] Analytics summarizers (unique DIDs / actions / credits) unit-tested.
- [x] Typecheck clean, TS tests pass, demo flow smoke-tested end to end.
- [x] Contract unit tests pass (9/9) and the WASM component builds:
      `contract/target/wasm32-wasip2/release/secretless_agent_contract.wasm`
      (194 KB, rustc 1.100.1, wasm32-wasip2).

Live since 19 Dec 2026 (key claimed by the owner, stored only in `.env`):

- [x] Contract registered on T3N testnet:
      `z:d5391e6475b486706ebb4441322aca25eca5ec0a:secretless`, id **1321**,
      private `keys` map (contract-only ACL).
- [x] Organisation `did:t3n:fcda2fdedabada74819834a50b876708305bb923`,
      agent `did:t3n:fdb5a245f05f150be4f2956410585e7e8b2a6f77` funded
      300 credits, granted only `act` + Groq/OpenRouter/OpenAI hosts.
- [x] Boundary proven live: agent `store-key` refused HTTP 403;
      `status` returns booleans only.
- [x] Analytics unblocked: the walkthrough org "My Project" was left via
      `leaveOrganisation()` (it made `getActivityLog()` scope ambiguous);
      `npm run t3:analytics` now reads real activity (uniqueUsers 1,
      actions 0 until a provider key is sealed) and balance
      (~14,560 credits, 19 Dec 2026).

Live `act` verified 19 Dec 2026 (OpenRouter free key sealed self-only;
agent answered via `nvidia/nemotron-3.5-lightning:free`,
`key_seen_by_agent: false`; agent `store-key` refused HTTP 403 again).
Analytics at last export: uniqueUsers 1, keysSealed 1, totalActions 11,
successfulActions 3, balance ~12,985 credits. Demo video recorded
(`docs/demo/secretless-agent-demo.mp4`, 75s). What remained at the time
— visibility posts (X tagging @terminal3io, developer Telegram) and the
DoraHacks submission — never happened: the 3-BUIDL limit blocked the
submission and the 24 Dec 22:59 WIB deadline passed (see SUBMISSION.md).
Integration lesson: org-owned agents need both the member delegation
grant and an org egress entry (`setAgentEgress`), or egress is deny-all.

## Remaining steps to a live testnet demo (in order)

1. **Claim the key** (owner, ~2 min): claim page → Google login → copy the
   key immediately (shown once) → put it in `.env` as `T3N_API_KEY`.
   Never paste it into chat, a repo, or a screenshot.
2. **Build the contract**: `npm run contract:test && npm run contract:build`
   → `contract/target/wasm32-wasip2/release/secretless_agent_contract.wasm`.
3. **Setup**: `npm run t3:setup` — registers `z:<tid>:secretless`, creates
   the private `keys` map, creates the organisation + agent, funds the agent
   with 300 credits, grants it `act` + the three provider hosts. Save the
   printed `ORG_DID / AGENT_DID / AGENT_API_KEY / CONTRACT_ID / USER_DID`
   into `.env` (agent key also shown once).
4. **First live action**: `npm run dev`, seal a free Groq key in the UI,
   ask a question. Verify: real answer returns, `key_seen_by_agent: false`,
   and the agent cannot call `store-key` (expect refusal — film this).
5. **Verify traction plumbing**: `npm run t3:analytics` shows unique DIDs,
   action count and invocation credit charges; screenshot for submission.
6. **Harden before inviting users**: confirm grant expiry/revoke path,
   confirm a second user DID can seal + act (member delegation), rate-limit
   the public server, decide hosting (single Node process is enough).
7. **Publish**: public GitHub repo (this folder), README as-is, no `.env`,
   no keys in history. Deploy the UI somewhere public with demo mode off
   only once the live flow is verified.

## Traction plan (80% of the score)

Traction = credits consumed across **unique DIDs**, so the goal is many
real users each sealing a key and running actions, not one user looping.

- **Onboarding friction is the enemy.** Ideal flow: land on the page → sign
  in (their own T3N DID via the claim/Google flow) → paste a free Groq key →
  ask a question → share. Every extra step loses users; keep it to one screen.
- **Free keys lower the bar**: lead with Groq (free tier, no card). Link
  straight to the provider key page from the UI.
- **Seed users where agent builders already are**: Terminal 3 developer
  Telegram (also a visibility gauge), DoraHacks community, X posts tagging
  @terminal3io, and the owner's existing crypto/agent circles. Ask each
  person to run 2–3 real actions, not one.
- **Make the proof visible**: the traction panel (unique DIDs, actions,
  credits) is on the landing page and in the video; export
  `npm run t3:analytics` output for the submission form.
- **Fund the agent generously** so actions never fail on credit: testnet
  credits are covered by Terminal 3 during the grant period; top up before
  every push. A failed first action is a lost user and lost traction.
- **Do not fake it**: no Sybil DIDs, no scripted loops from one DID. The
  metric is unique DIDs and the activity log is auditable; fake traction
  risks disqualification and is visible in the data.

Realistic expectation: with 236 registered hackers and only 2 paid places,
this is an uphill entry. The controllable wins are a working live demo,
real (even if modest) unique-DID usage, and strong visibility content.

## Visibility plan (20% of the score)

- Follow @terminal3io on X; join the developer Telegram (@terminal3developer)
  and post the build there with a question/feedback ask, not just a link.
- Post a build thread on X tagging @terminal3io: the problem (agents holding
  keys), the 30-second demo clip, the audit log screenshot, the traction
  numbers. Pin it; quote-post updates as users onboard.
- Short demo video (below) doubles as the submission video and the social
  clip — make it once, use it everywhere.
- Write one short post (X thread or blog) on the pattern: "sealed keys +
  scoped grants + audit" as a reusable ADK recipe, linking the repo.

## Demo video script outline (60–90 seconds)

1. (0:00) Hook: "Your AI agent has your API key in a .env file. One prompt
   injection and it's gone. Mine never sees it."
2. (0:10) Seal a Groq key in the UI. Show status: sealed, boolean only.
3. (0:25) Ask a question; the agent answers. Point at
   `key_seen_by_agent: false` and the model/usage line.
4. (0:40) Try to make the agent steal/replace the key: `store-key` refused
   on a delegated call. Show the refusal.
5. (0:55) Traction panel + audit log: unique DIDs, actions, credits
   consumed, every action host-stamped.
6. (1:10) Close: "Secretless Agent, built on Terminal 3. Repo link below —
   seal your key and try it."

Record after the live flow works; demo mode is only a rehearsal fallback
and must be labelled as such if it ever appears on camera.

## Submission checklist

- [x] Live testnet flow verified end to end (seal → grant → act → audit)
- [x] Public GitHub repo, README complete, no secrets in history
- [x] Demo video recorded (75s, in repo docs/demo/); verify link logged-out after push
- [x] Traction proof exported (`npm run t3:analytics`, numbers in README/SUBMISSION.md)
- [ ] Visibility: X post tagging @terminal3io, Telegram post, follow —
      not done as grant entries
- [ ] DoraHacks submission — **never submitted**: 3-BUIDL limit, no
      exception granted, deadline **24 Dec 22:59 WIB** passed
