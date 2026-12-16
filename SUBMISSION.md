# SealedMilestone — Stellar Hacks: Full Orbit submission draft

**Tagline:** Escrow for confidential digital deliverables on Stellar.
Commit the hash, fund the escrow, reveal a sealed bundle — silence
releases or refunds automatically.

## Problem
Security reports, audits, research, datasets, and agent deliverables have
a two-sided trust problem: the buyer can copy the work and refuse to pay;
the seller will not show it before payment is guaranteed. x402 (live on
Stellar mainnet in 2026) solves paying per request — it does not solve
paying for something you must not see first.

## What we built
- **Soroban escrow contract** (Rust, soroban-sdk 30): create with
  deliverable + terms hash commitments, fund any SEP-41 token, reveal,
  accept, dispute, arbiter split (basis points), cancel, and
  permissionless `claim_timeout` — buyer ghosting auto-releases to the
  seller, seller non-delivery auto-refunds the buyer. No admin key.
- **Sealed bundles**: X25519 + HKDF-SHA256 + AES-256-GCM encryption to the
  buyer; opening verifies the plaintext hashes to the on-chain commitment,
  so the deliverable cannot be swapped after funding.
- **CLI + JS client + static web page** (commitment calculator, proof
  viewer with explorer links).
- **Tests**: 11 contract tests (state machine, deadlines, double-settle,
  split rounding, conservation across escrows) + 5 crypto tests.

## Proof it runs (Stellar testnet)
Contract `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`,
deploy tx `bdde41935bc2dd9169c8bc128edafcbdfa39d557479d749f2507b33a629494cf`.
Three end-to-end scenarios with real transactions in `proof.json`:
happy path 5 XLM → Released; buyer ghosting 3 XLM → auto-Released via
keeper timeout; dispute 4 XLM → arbiter 75/25 Split.

## Links
- Repo: https://github.com/pikyoe/sealed-milestone
- Web: https://pikyoe.github.io/sealed-milestone/web/

## Honest limits
Unaudited, testnet only. The contract cannot judge deliverable quality —
that is the review window plus arbiter on dispute. Metadata is public;
content never touches the chain.

## Roadmap
USDC mainnet pilot with agent-market sellers, x402-gated verifier
attestations, multi-milestone escrows, reputation receipts from settled
escrows.
