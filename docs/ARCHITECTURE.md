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

1. **Commitment (hash)** — seller commits `SHA-256(deliverable)` and
   `SHA-256(terms)` on-chain before funding. The deliverable cannot be
   swapped afterwards; the terms cannot be rewritten. Exact byte
   definitions: [CRYPTO_SPEC.md](CRYPTO_SPEC.md).
2. **Sealed bundle (off-chain crypto)** — deliverable encrypted to the
   buyer's X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral key
   per bundle). v2 bundles bind escrow id, parties, and hashes into the
   KDF and AEAD, so they cannot be replayed into another escrow. Only
   the buyer can open it; opening verifies the commitment. The contract
   cannot perform that verification — it is the buyer's step, before
   accept.
3. **Escrow (Soroban contract)** — custody, deadlines, dispute split,
   permissionless timeout settlement, events. The contract never sees
   plaintext, only hashes, amounts, parties, and timing (all public).

```
 seller                buyer                 arbiter        anyone
   |  create(commit)     |                      |              |
   |-------------------->|  fund                |              |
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

**Deployed version:** the dispute-deadline fallback, stored `reason_hash`,
and v2 context-bound bundles are live in the current testnet proof
(4 scenarios, 18 txs; see `proof.json` / `deployment.json`). The
`create` signature includes `dispute_window`; old clients cannot create
escrows on this deploy.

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
  escrow; named by the seller at creation, accepted by the buyer
  funding, fixed thereafter, with a 50/50 timeout fallback if they
  vanish.
- Buyer seal-key compromise exposes that buyer's bundles, not funds.
- A bundle that does not open to the commitment (garbage reveal) is
  detectable by the buyer before accepting; dispute evidence is the
  anchored bundle hash + stored reason hash, with the actual evidence
  exchanged off-chain.
- Contract and crypto composition are unaudited, testnet only.
