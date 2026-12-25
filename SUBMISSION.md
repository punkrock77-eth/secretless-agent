# Terminal 3 Build+Scale — BUIDL submission text (never submitted)

Hackathon: Terminal 3 Build+Scale Agent Micro Grant (DoraHacks)
Deadline was 24 Dec 2026, 22:59 WIB. Builder: punkrock77 (solo).
Contact: Telegram @Pachinko88 (primary), Discord punkrock77.eth (backup).

**Outcome:** this text was prepared but never submitted. DoraHacks'
3-BUIDL limit for new builders was already filled, no exception was
granted, and the deadline passed on 24 Dec 2026. It is kept as a record
of what was built and verified on testnet — not as a live entry.

## Title

Secretless Agent — your AI agent uses your API keys without ever seeing them

## Description (as prepared, unsubmitted)

Every agent framework today asks you to paste your OpenAI / Groq /
OpenRouter key into a .env file the agent process can read. One prompt
injection, one leaked log, one compromised tool — and your key is gone.

Secretless Agent removes the key from the agent entirely, using the
Terminal 3 Agent Developer Kit (T3N confidential compute):

1. You seal your key into a TEE contract's private KV map, keyed to your
   DID. Key management is self-only: the contract refuses store-key and
   forget-key on delegated calls, so an agent can never plant, replace or
   delete a key.
2. You grant the agent exactly one function — act — and exactly the
   provider hosts it may reach (allowed_hosts in the delegation grant,
   plus the org egress entry an org-owned agent also needs).
3. The agent asks a question. Inside the enclave, the contract reads your
   sealed key, calls the allowlisted provider with it, and returns only
   the answer text and token counts. Provider error bodies are never
   echoed; if a provider ever returned your key in its answer, the
   contract refuses to pass it on.
4. Everything is audited and metered. Each action lands in the
   organisation activity log with contract-supplied labels, emits a
   host-stamped audit event, and consumes T3 credits billed to the agent.

Live on T3N testnet, verified 19 Dec 2026:

- Contract z:d5391e6475b486706ebb4441322aca25eca5ec0a:secretless
  (contract id 1321), private keys map with contract-only ACL.
- Organisation did:t3n:fcda2fdedabada74819834a50b876708305bb923,
  agent did:t3n:fdb5a245f05f150be4f2956410585e7e8b2a6f77, granted only
  act + the three provider hosts (Groq / OpenRouter / OpenAI).
- An OpenRouter key was sealed via self-only store-key, then the granted
  agent answered through it (nvidia/nemotron-3.5-lightning:free, real
  answer + token counts, key_seen_by_agent: false).
- Boundary proven live: the agent calling store-key is refused with
  HTTP 403; status returns booleans only.
- One integration lesson worth sharing: an org-owned agent needs BOTH
  the member delegation grant AND an org egress entry (setAgentEgress).
  Without the egress entry the node resolves deny-all outbound HTTP and
  act fails — we hit this, diagnosed it, and fixed it in the open.

Traction (real, from npm run t3:analytics, 19 Dec 2026): uniqueUsers 1,
uniqueAgents 1, keysSealed 1, totalActions 11, successfulActions 3 (the
8 failures were our own egress/model debugging attempts, counted
honestly), balance ~12,985 testnet credits. Small and real: no fake
DIDs, no scripted loops. The plan to grow it is in the repo PLAN.md —
one-screen onboarding with a free provider key, seeded where agent
builders already are, traction panel public.

## Links

- GitHub repo (primary): https://github.com/punkrock77-eth/secretless-agent
- Demo video (75s, live terminal output):
  https://github.com/punkrock77-eth/secretless-agent/blob/main/docs/demo/secretless-agent-demo.mp4

## Visibility plan (20%) — planned, not carried out for this grant

These steps were planned while submission still looked possible; they
were not done as grant entries and no visibility score was earned:

- Follow @terminal3io on X; post a build thread tagging @terminal3io:
  the problem (agents holding keys), the 75-second demo, the audit log,
  the traction numbers.
- Join the Terminal 3 developer Telegram (@terminal3developer) and post
  the build there with a feedback ask, including the egress-entry lesson.
- Short post on the pattern — "sealed keys + scoped grants + audit" — as
  a reusable ADK recipe, linking the repo.

## Form notes (historical)

- Team: solo, punkrock77. Looking for teammates: No.
- No KYC, no wallet address, nothing was paid.
- The intended submit-by date (23 Dec, ahead of the 24 Dec 2026
  22:59 WIB deadline) passed without submission for the reason above.
