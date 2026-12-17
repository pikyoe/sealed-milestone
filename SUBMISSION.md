# SealedMilestone — Stellar Hacks: Full Orbit submission draft

> Internal draft for the DoraHacks BUIDL form. Copy each section into the
> matching field. **Not submitted yet** — see the checklist at the bottom.

## Project name

SealedMilestone

## Tagline

Escrow for confidential digital deliverables on Stellar. Commit the hash,
fund the escrow, reveal a sealed bundle — silence releases or refunds
automatically.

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
  deliverable + terms hash commitments, fund with any SEP-41 token
  (XLM, USDC, …), reveal, accept, dispute with a reason hash, arbiter
  split in basis points, cancel — and permissionless `claim_timeout`.
  Buyer ghosts past the review deadline → seller is paid. Seller never
  reveals → buyer is refunded. Anyone may call it; silence settles.
  No admin key.
- **Sealed bundles**: the deliverable is encrypted to the buyer only
  (X25519 + HKDF-SHA256 + AES-256-GCM, fresh ephemeral key per bundle).
  Opening a bundle verifies the plaintext hashes to the commitment
  recorded before funding, so the deliverable cannot be swapped after
  the buyer pays in. Content never touches the chain — only hashes do.
- **CLI + JS client**: the full lifecycle from a terminal (seal-keygen,
  seal, create, fund, reveal, open, accept, dispute, resolve, timeout,
  status), secrets via environment variables only.
- **Static web page**: explains the flow, computes SHA-256 commitments
  locally in the browser, and renders the testnet proof with explorer
  links.
- **Tests**: 11 contract tests (state machine, deadline enforcement,
  double-settlement rejection, split rounding, fund conservation across
  escrows) + 5 JS crypto tests (seal/open, commitment verification).

## Proof it runs (Stellar testnet)

Contract `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`,
deploy tx
[`bdde4193…`](https://stellar.expert/explorer/testnet/tx/bdde41935bc2dd9169c8bc128edafcbdfa39d557479d749f2507b33a629494cf).
Three escrows ran end-to-end with real transactions — full hash list in
`proof.json` in the repo:

| Scenario | Amount | Outcome | Final tx |
|---|---|---|---|
| Happy path (escrow #0) | 5 XLM | Buyer opened the bundle, verified the commitment, accepted | [`accept`](https://stellar.expert/explorer/testnet/tx/31bc0b824e07b55f5cdb4f1479cb663395002bece9b8326046f91ac2be56a0b0) → `Released` |
| Buyer ghosting (escrow #1) | 3 XLM | 25s review window lapsed in silence; a third party called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/3d5145c44a97edf6a98c26996708132e518e35e63f117b4479b60571c8f045c5) → `Released` |
| Dispute (escrow #2) | 4 XLM | Buyer disputed with a reason hash; arbiter split 75/25 | [`resolve`](https://stellar.expert/explorer/testnet/tx/103c6a318890462db09b1acc388ae587e9d022518776c52b2cc00137916636fd) → `Split` |

All three used the same sample deliverable (`examples/sample-report.md`,
commitment `74fe0b01…`), so anyone can recompute the hash and check it
against what was funded.

## Links

- Repo: https://github.com/pikyoe/sealed-milestone
- Live proof viewer: https://pikyoe.github.io/sealed-milestone/web/
- Demo video: _TODO — record from `docs/DEMO.md`, paste link here_
- Contract (testnet): `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`

## Honest limits

- Unaudited and testnet-only. No mainnet deployment, no real funds —
  this needs an audit before either.
- The contract cannot judge deliverable quality. It enforces hashes,
  deadlines, and splits; quality is the buyer's review window and, on
  dispute, the arbiter.
- The arbiter is trusted for disputed escrows only. It can split a
  disputed escrow arbitrarily; it cannot touch undisputed funds.
- Metadata (parties, amount, timing) is public on-chain. Only the
  deliverable content is confidential.
- Bundle delivery transport (email, IPFS, agent message) is out of
  scope; the chain anchors the bundle hash and reveal time, not receipt.

## Roadmap

- USDC pilot on mainnet with agent-market sellers, after an audit.
- Multi-milestone escrows: staged release against per-milestone
  commitments instead of all-or-nothing.
- Verifier attestations: automated or third-party checks (e.g. an
  x402-gated reproducer) feeding evidence into disputes.
- Reputation receipts: settled escrows as portable proof a seller
  delivered and a buyer paid.

---

## Pre-submit checklist (internal — do not paste into the form)

Deadline: **30 Dec 2026, 03:00 WIB**. Nothing below is done until it's
checked here.

- [ ] Record the demo video from `docs/DEMO.md` (2–3 min; pre-flight
      first, especially the commitment-paste check and pre-loaded
      explorer tabs). Upload it and paste the link into Links above.
- [ ] Watch the recording once end-to-end: readable text, audible
      narration, no secrets or notifications on screen, hashes legible.
- [ ] Push the latest docs (README, `docs/DEMO.md`) to
      github.com/pikyoe/sealed-milestone and confirm the repo is public.
- [ ] Open every link above in a private/incognito window: repo, live
      viewer, deploy tx, and the three final-tx explorer links. Confirm
      the viewer shows escrows #0/#1/#2 at 5/3/4 XLM.
- [ ] Confirm `proof.json` in the pushed repo is still the original run
      (escrow IDs 0, 1, 2) — if `src/demo.mjs` was re-run locally,
      restore the backup before pushing.
- [ ] Re-run `npm test` (5 tests) and `cargo test -p sealed-milestone`
      (11 tests) on the exact commit being submitted.
- [ ] Check the BUIDL form's actual fields and limits (tagline length,
      category/track selection, team members, any required Stellar
      address or social links) and adapt the sections above to fit —
      don't assume the field names match this draft.
- [ ] Fill in the demo-video link in the form and in Links above; remove
      the TODO.
- [ ] Final read of the filled form for overclaims: testnet and
      unaudited must stay explicit; no mainnet or audit claims.
- [ ] Submit, then save the BUIDL URL and a screenshot/confirmation
      here. (Submission itself only on Yudi's explicit order.)
