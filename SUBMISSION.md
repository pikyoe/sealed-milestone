# SealedMilestone — Stellar Hacks: Full Orbit submission

Submitted to DoraHacks on 22 December 2026:
https://dorahacks.io/build/55883
Hackathon deadline: 2026-12-30 03:00 WIB.

## Project name

SealedMilestone

## Tagline

Escrow for confidential-content digital deliverables on Stellar
(contents sealed, metadata public). Commit the hash, fund the escrow,
reveal a sealed bundle — silence releases or refunds automatically.
Unaudited, testnet only.

## Problem

Security reports, audits, research, datasets, and agent deliverables
share a two-sided trust problem. The buyer can copy the work and refuse
to pay — "not valid", or ghosting after asking for the full report. The
seller won't show the work before payment is guaranteed. Neither side
can safely move first.

Per-request payment rails solve *paying*. They don't solve paying for
something you must not see first. That gap is where bug-bounty triage,
freelance audits, and agent-market deliverables get stuck today, held
together by reputation and hope.

## What we built

- **Soroban escrow contract** (Rust, soroban-sdk 30): create with
  deliverable + terms hash commitments, fund, reveal, accept, dispute
  with a stored reason hash, arbiter split in basis points, cancel —
  and permissionless `claim_timeout` (anyone may execute; beneficiary
  fixed by state, never the caller). Buyer ghosts → seller paid.
  Seller never reveals → buyer refunded. Arbiter never resolves within
  the dispute window → neutral 50/50 split. No admin key over
  non-disputed funds; arbiter split power is explicit trusted
  authority. SEP-41-compatible by design, demonstrated with native
  XLM on testnet only.
- **Arbiter consent**: the seller proposes the arbiter at creation, and
  the buyer explicitly consents at funding — `fund(expected_arbiter)`
  rejects the transaction if the named arbiter does not match the one
  stored in the escrow. Distinct seller/buyer/arbiter addresses are
  enforced, but that does not prove the arbiter is independent.
- **Sealed bundles**: encrypted to the buyer only (X25519 +
  HKDF-SHA256 + AES-256-GCM, fresh ephemeral key; v2 binds
  escrow/parties/hashes into KDF + AEAD against replay). The current
  v3 commitment is salted — `SHA-256(salt || plaintext)` with a
  32-byte salt carried inside the encrypted payload, so the public
  commitment alone does not enable dictionary guessing of a
  predictable deliverable. Legacy v1/v2 bundles used an unsalted
  commitment and can still be opened. Buyer verifies plaintext against
  the pre-funding commitment before accepting — the contract cannot
  check this, and a garbage reveal is caught only by that check.
  Content never touches the chain. No sender authentication in this
  version.
- **CLI + JS client**: full lifecycle (seal-keygen, seal, verify, open,
  create, fund, reveal, accept, dispute, resolve, timeout, status),
  secrets via env only. `verify`/`accept` can read the escrow from
  chain via `--id` instead of trusting hand-copied hashes. Guarded
  `accept --bundle` refuses to send if verification fails.
- **Static web page**: flow explainer, local salted-commitment
  calculator (text or file, nothing uploaded), testnet proof as
  per-scenario timelines with explorer links.
- **Tests**: contract tests (state machine, deadline boundaries,
  double-settlement, split rounding, arbiter-timeout fallback, invalid
  inputs, conservation) + JS crypto tests (round-trips, v1
  compatibility, context binding/replay, tamper, garbage-reveal
  detection, known-answer vector).

## Proof it runs (Stellar testnet)

Contract `CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY`,
deploy tx
[`efdc5793…`](https://stellar.expert/explorer/testnet/tx/efdc5793e5322ccf97b3afd702ac7142f90163a89b87ca4c51e914645477152a).
Four escrows ran end-to-end with real transactions — full hash list in
`proof.json` in the repo:

| Scenario | Amount | Outcome | Final tx |
|---|---|---|---|
| Happy path (escrow #0) | 5 XLM | Demo script verified v3 bundle vs on-chain escrow (self-reported), accepted | [`accept`](https://stellar.expert/explorer/testnet/tx/89c10e09b64a2bddacc506ddd31472a0d126d268ddedb85588da4fda52578d9c) → `Released` |
| Buyer ghosting (escrow #1) | 3 XLM | 25s review window lapsed in silence; an unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/71fa5e9ba1597126b21634cb7341a48ea08e57cf16c2bd885d6faade58a61e6b) → `Released` |
| Dispute (escrow #2) | 4 XLM | Buyer disputed with a reason hash; arbiter split 75/25 | [`resolve`](https://stellar.expert/explorer/testnet/tx/fcb34494360d6fde751d505734eb7aab8c2860b8c47b6c4932d0d521a62d4525) → `Split` |
| Arbiter disappears (escrow #3) | 2 XLM | Buyer disputed; 25s dispute window lapsed with arbiter silent; unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/6de6f5d03be225c589f0e19a78a0d1fe3de910c00f87032beb55c811eebc16a6) → `Split` 50/50 |

All four used v3 bundles (salted commitments, fresh salt per escrow,
buyer arbiter-consent funding, chain-bound verification) and the same
sample deliverable (`examples/sample-report.md`, plaintext SHA-256
`74fe0b01…` — not the commitment; per-escrow salted commitments are in
`proof.json`, happy path `e43c98b8…`). The 18 transactions are the total across the four
scenarios (4 + 4 + 5 + 5). This proof demonstrates the paths execute
on the current contract; it is not evidence of robustness. The
"buyer verified" step in the demo is self-reported by the demo script,
not an independent attestation.

## Links

- BUIDL: https://dorahacks.io/build/55883
- Repo: https://github.com/pikyoe/sealed-milestone
- Live proof viewer: https://pikyoe.github.io/sealed-milestone/web/
- Demo video: `sealed-milestone-demo.mp4` in the repo (2:59, 1920x1080,
  burned-in captions + `sealed-milestone-demo.srt`)
- Contract (testnet): `CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY`

## Honest limits

- Unaudited and testnet-only. No mainnet deployment, no real funds —
  this needs an audit before either.
- The contract cannot judge deliverable quality, and cannot verify a
  revealed bundle decrypts to the commitment. Buyer's
  verify-before-accept, review window, and arbiter cover the rest.
- By the time a dispute is filed, the buyer already holds the
  plaintext — a dispute decides payment, it cannot un-deliver the
  content. The stored reason hash commits to a reason; it is not
  evidence. An arbiter needs actual evidence off-chain: the sealed
  bundle plus the buyer's seal key, or the plaintext + salt +
  commitment/terms.
- The arbiter is trusted for disputed escrows only: proposed by the
  seller at creation, explicitly consented to by the buyer at funding
  (`fund(expected_arbiter)` rejects a mismatch), able to split
  arbitrarily including collusively, unable to touch undisputed
  funds, 50/50 timeout fallback if they vanish. Distinct addresses do
  not prove independence.
- Metadata (parties, amount, timing, hashes) is public. Only bundle
  contents are confidential. No sender authentication.
- Bundle transport is a defined off-chain interface (JSON file, any
  channel); chain anchors bundle hash + reveal time, not receipt.
  Non-arrival ⇒ dispute within the review window.

## Roadmap

- USDC pilot on mainnet with agent-market sellers, after an audit.
- Multi-milestone escrows: staged release against per-milestone
  commitments instead of all-or-nothing.
- Verifier attestations: automated or third-party checks (e.g. an
  x402-gated reproducer) feeding evidence into disputes.
- Reputation receipts: settled escrows as portable proof a seller
  delivered and a buyer paid.
