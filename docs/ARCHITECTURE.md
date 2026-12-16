# Architecture

## Problem
Confidential digital work (security reports, audits, research, datasets,
agent deliverables) has a two-sided trust problem:
- Buyer can copy the deliverable, then refuse to pay ("not valid", ghosting).
- Seller will not show the work before payment is guaranteed.
Agent markets and bug-bounty triage hit this daily; x402 solves *paying*,
not *paying for something you must not see first*.

## Design
Three layers, each doing only what it is good at:

1. **Commitment (hash)** — seller commits `SHA-256(deliverable)` and
   `SHA-256(terms)` on-chain before funding. The deliverable cannot be
   swapped afterwards; the terms cannot be rewritten.
2. **Sealed bundle (off-chain crypto)** — deliverable encrypted to the
   buyer's X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral key per
   bundle). Only the buyer can open it; opening verifies the commitment.
3. **Escrow (Soroban contract)** — custody, deadlines, dispute split,
   permissionless timeout settlement, events. The contract never sees
   plaintext.

## State machine
```
Proposed --fund(buyer)--> Funded --reveal(seller)--> Revealed
   |                         |                          |  |
   +--cancel--> Cancelled    | reveal deadline          |  +--accept(buyer)--> Released
                             v                          +--dispute(buyer)--> Disputed
                          Refunded                      |                      |
                             (claim_timeout)            | review deadline      +--resolve(arbiter, bps)-->
                                                        v                      Released/Refunded/Split
                                                     Released
                                                     (claim_timeout)
```

## Why Stellar / Soroban
- SEP-41 token interface: escrow is asset-agnostic (native XLM SAC, USDC
  SAC, any SEP-41 token) with one `transfer` call.
- `require_auth` per role; no admin key can move escrowed funds.
- ~5s finality and sub-cent fees make small milestones viable.
- x402/MPP (2026) cover per-request agent payments; SealedMilestone covers
  the negotiated, confidential, higher-value deliverable next to them.

## Trust model
- Arbiter is trusted only for disputed escrows, only to split that escrow.
- Buyer key compromise exposes that buyer's bundles, not funds.
- Seller revealing a bundle that does not open to the commitment is
  detectable by the buyer before accepting; dispute evidence is the
  bundle hash + reason hash recorded on-chain.
- Contract is unaudited, testnet only. See THREAT_MODEL.md.
