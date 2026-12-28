# Research notes — SealedMilestone

Background research behind the design, kept as a public summary of the
problem space and the choices it led to.

## The problem space

Confidential digital work — security reports, audits, research,
datasets, agent deliverables — has a two-sided trust problem. The buyer
can copy the deliverable and refuse to pay, or ghost after triage asks
for the full report. The seller will not show the work before payment
is guaranteed. Neither side can safely move first, so deals stall or
run on reputation and hope.

Per-request payment rails (the x402 / MPP family of agent-payment
protocols on Stellar) solve *paying*. They do not solve paying for
something the buyer must not see first: the payment and the reveal
need to be bound together, with a predetermined outcome if either
side goes silent. That gap is what SealedMilestone targets — a
negotiated, one-to-one sale of a confidential deliverable, with
acknowledgement deadlines modelled on bug-bounty triage.

## Why Stellar / Soroban

- Encryption provides confidentiality; Soroban provides settlement
  enforcement. Stellar itself does not make anything private, and the
  design does not claim otherwise: bundle contents are sealed
  off-chain, metadata (parties, amount, timing, hashes) is public.
- SEP-41 gives one `transfer` interface for asset-denominated escrow.
  The contract is SEP-41-compatible by design and demonstrated with
  native XLM on testnet only; other assets are untested.
- `require_auth` gives clean per-role authorization (seller, buyer,
  arbiter), and there is no admin key over non-disputed funds.
- Fast finality and low fees suit small milestones; exact mainnet
  costs have not been profiled, so no fee figure is claimed.

References:

- https://www.risein.com/programs/stellar-hacks-full-orbit
- https://developers.stellar.org/docs/build/agentic-payments/x402
- https://developers.stellar.org/docs/build/agentic-payments/mpp

## Design choices the research led to

- **Commit before funding.** The seller records a hash commitment to
  the deliverable and to the terms before the buyer locks funds, so
  neither can be swapped or rewritten afterwards. The current (v3)
  commitment is salted — `SHA-256(salt || plaintext)`, 32-byte salt
  inside the encrypted payload — so a predictable deliverable cannot
  be dictionary-guessed from the public commitment. Legacy v1/v2
  bundles used an unsalted commitment and remain openable.
- **Sealed reveal.** The deliverable travels as a bundle encrypted to
  the buyer only (X25519 + HKDF-SHA256 + AES-256-GCM); v2+ bundles
  bind escrow/parties/hashes into the KDF and AEAD so they cannot be
  replayed into another escrow. Only the bundle hash is anchored
  on-chain.
- **Silence settles.** Buyer ghosting past the review deadline pays
  the seller; seller non-reveal refunds the buyer; an arbiter who
  never resolves a dispute triggers a neutral 50/50 split. Timeout
  execution is permissionless, but the beneficiary is fixed by state,
  never the caller — funds cannot lock forever, and no party needs to
  be online to be paid what a deadline already decided.
- **Explicit, boxed-in arbitration.** The seller proposes the arbiter
  at creation; the buyer explicitly consents at funding via
  `fund(expected_arbiter)`, which rejects a mismatch. The arbiter can
  only split an already-disputed escrow. Distinct addresses do not
  prove independence, and by dispute time the buyer already holds the
  plaintext — arbitration decides payment, not access. The stored
  reason hash is a commitment to a reason, not evidence; an arbiter
  needs the bundle plus the buyer's seal key, or plaintext + salt +
  commitment/terms, exchanged off-chain.
- **Honest limits.** Unaudited, testnet-only, no sender
  authentication, bundle transport is an off-chain interface (hash
  anchored, receipt not proven), and the contract cannot judge
  quality or verify a bundle decrypts to the commitment — that check
  is the buyer's, before accepting.

## Positioning

SealedMilestone is deliberately narrow: one seller, one buyer, one
confidential deliverable, one escrow. It is not a marketplace, not a
per-request payment rail, and not a privacy system. The pitch in one
line: per-request payments let agents pay; SealedMilestone lets a
researcher or agent hand over valuable work before payment can be
stolen or withheld indefinitely.
