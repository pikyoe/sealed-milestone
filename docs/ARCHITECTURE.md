# Architecture

## Problem
Confidential digital work (security reports, audits, research, datasets,
agent deliverables) has a two-sided trust problem:
- Buyer can copy the deliverable, then refuse to pay ("not valid", ghosting).
- Seller will not show the work before payment is guaranteed.
Agent markets and bug-bounty triage hit this daily; per-request payment
rails solve *paying*, not *paying for something you must not see first*.

Concrete shapes of the same deal:
- **Security report:** researcher commits the report hash; the program
  funds; the sealed report is revealed; triage accepts or disputes
  instead of asking for the full report before any commitment to pay.
- **Freelance source code:** developer commits the archive hash; client
  funds; sealed archive is revealed; client verifies the hash before
  releasing payment for code they could otherwise copy unpaid.
- **Data sale:** provider commits the dataset hash; buyer funds; sealed
  dataset is revealed; neither side had to trust the other's promise.

## Design
Three layers, each doing only what it is good at:

1. **Commitment (hash)** — seller commits a salted deliverable
   commitment, `SHA-256(salt || plaintext)` (v3; 32-byte salt carried
   inside the encrypted bundle payload, secret until reveal), and
   `SHA-256(terms)` on-chain before funding. The deliverable cannot be
   swapped afterwards; the terms cannot be rewritten; and the public
   commitment alone does not enable dictionary-guessing a predictable
   deliverable. Legacy v1/v2 bundles used an unsalted
   `SHA-256(plaintext)` commitment and can still be opened. Exact byte
   definitions: [CRYPTO_SPEC.md](CRYPTO_SPEC.md).
2. **Sealed bundle (off-chain crypto)** — deliverable encrypted to the
   buyer's X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral key
   per bundle). v3 bundles bind escrow id, parties, and hashes into the
   KDF and AEAD, so they cannot be replayed into another escrow. Only
   the buyer can open it; opening verifies the commitment. The contract
   cannot perform that verification — it is the buyer's step, before
   accept.
3. **Escrow (Soroban contract)** — custody, deadlines, dispute split,
   permissionless timeout settlement, events. The contract never sees
   plaintext, only hashes, amounts, parties, and timing (all public).

```
 seller                buyer                 arbiter        anyone
   |  create(commit,     |                      |              |
   |   proposed arbiter) |                      |              |
   |-------------------->|  fund(expected_      |              |
   |                     |   arbiter)           |              |
   |  seal bundle (v2,   |-----> [contract]     |              |
   |  context-bound)     |                      |              |
   |  reveal(bundleHash) |                      |              |
   |-------------------->|  verify locally      |              |
   |                     |  accept -----------> pay seller    |
   |                     |  dispute(reasonHash) |              |
   |                     |                      | resolve(bps) |
   |  silence paths: claim_timeout (executor: anyone,           |
   |  beneficiary: fixed by state — buyer / seller / 50-50) ----|
```

## State machine
```
Proposed --fund(buyer)--> Funded --reveal(seller)--> Revealed
   |                         |                          |  |
   +--cancel--> Cancelled    | reveal deadline          |  +--accept(buyer)--> Released
                             v                          +--dispute(buyer)--> Disputed
                          Refunded                      |                      |
                             (claim_timeout)            | review deadline      +--resolve(arbiter, bps)-->
                                                        v                      Released/Refunded/Split
                                                     Released                   |
                                                     (claim_timeout)            | dispute deadline
                                                                                v
                                                                               Split 50/50
                                                                               (claim_timeout)
```
Deadlines are strict: an action is allowed at the deadline second;
`claim_timeout` unlocks one second after. Terminal states reject every
further transition.

Funding is also the arbiter-consent step: the seller proposes the
arbiter at `create`, and `fund(expected_arbiter)` reverts if the
arbiter the buyer names differs from the one stored in the escrow.
Consent is therefore explicit and to a specific arbiter — but distinct
seller/buyer/arbiter addresses do not prove the arbiter is
independent of either side.

**Deployed version:** bounded windows (20s–30d) with saturating
deadline math, buyer arbiter consent in `fund(expected_arbiter)`, the
dispute-deadline fallback, stored `reason_hash`, and v3 salted-commitment
bundles are live in the current testnet proof (4 scenarios, 18 txs;
see `proof.json` / `deployment.json`).

## Why Stellar / Soroban
- The encryption layer provides confidentiality; Soroban provides
  settlement enforcement. Stellar itself does not make anything private.
- SEP-41 gives one `transfer` interface for asset-denominated escrow.
  The contract is SEP-41-compatible **by design**; it has been
  **demonstrated with native XLM on testnet only**. Other assets
  (e.g. USDC SAC) are untested, and non-standard token behavior
  (fees, rebasing, pauses) is out of scope until tested.
- `require_auth` gives clean per-role authorization; there is no admin
  key over non-disputed funds.
- Fast finality and low fees keep small milestones economical; exact
  mainnet costs have not been profiled, so no fee figure is claimed.
- Per-request agent payments cover paying per call; SealedMilestone
  covers the negotiated, confidential, higher-value deliverable next
  to them.

## Trust model
Summary only — full version in [THREAT_MODEL.md](THREAT_MODEL.md).
- Arbiter is trusted only for disputed escrows, only to split that
  escrow; proposed by the seller at creation, explicitly consented to
  by the buyer at funding (`fund(expected_arbiter)` rejects a
  mismatch), fixed thereafter, with a 50/50 timeout fallback if they
  vanish. Distinct addresses do not prove independence.
- Buyer seal-key compromise exposes that buyer's bundles, not funds.
- A bundle that does not open to the commitment (garbage reveal) is
  detectable by the buyer before accepting. By dispute time the buyer
  already holds the plaintext — a dispute contests payment, it cannot
  un-deliver content. The stored reason hash commits to a reason; it
  is not evidence. An arbiter needs actual evidence off-chain: the
  sealed bundle + the buyer's seal key, or plaintext + salt +
  commitment/terms. If the arbiter is absent past the dispute window,
  the fallback is a neutral 50/50 split via `claim_timeout`.
- CLI `verify` / `accept --bundle` can read the escrow from chain via
  `--id`, so the commitment/context checked are the on-chain ones, not
  hand-copied values.
- Contract and crypto composition are unaudited, testnet only.
