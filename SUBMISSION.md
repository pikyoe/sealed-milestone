# SealedMilestone — Stellar Hacks: Full Orbit submission draft

> Internal draft for the DoraHacks BUIDL form. Copy each section into the
> matching field. **Not submitted yet** — see the checklist at the bottom.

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
- **Sealed bundles**: encrypted to the buyer only (X25519 +
  HKDF-SHA256 + AES-256-GCM, fresh ephemeral key; v2 binds
  escrow/parties/hashes into KDF + AEAD against replay). Buyer verifies
  plaintext against the pre-funding commitment before accepting — the
  contract cannot check this, and a garbage reveal is caught only by
  that check. Content never touches the chain. No sender
  authentication in this version.
- **CLI + JS client**: full lifecycle (seal-keygen, seal, verify, open,
  create, fund, reveal, accept, dispute, resolve, timeout, status),
  secrets via env only. Guarded `accept --bundle` refuses to send if
  verification fails.
- **Static web page**: flow explainer, local SHA-256 commitment
  calculator (text or file, nothing uploaded), testnet proof as
  per-scenario timelines with explorer links.
- **Tests**: 17 contract tests (state machine, deadline boundaries,
  double-settlement, split rounding, arbiter-timeout fallback, invalid
  inputs, conservation) + 16 JS crypto tests (round-trips, v1
  compatibility, context binding/replay, tamper, garbage-reveal
  detection, known-answer vector).

## Proof it runs (Stellar testnet)

Contract `CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6`,
deploy tx
[`6a431dca…`](https://stellar.expert/explorer/testnet/tx/6a431dca3f6f66348c38d570c2c1dbd3818042e9967f4d88771452d5e9b76435).
Four escrows ran end-to-end with real transactions — full hash list in
`proof.json` in the repo:

| Scenario | Amount | Outcome | Final tx |
|---|---|---|---|
| Happy path (escrow #0) | 5 XLM | Buyer verified v2 bundle hash/context/commitment, accepted | [`accept`](https://stellar.expert/explorer/testnet/tx/d88cd825752b3237bcf88821abecb3f8216e1fe9aa4759aa1c1c8466f78199af) → `Released` |
| Buyer ghosting (escrow #1) | 3 XLM | 25s review window lapsed in silence; an unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/d7e7cae5fc7616beee85640e24d1d1894aec577f80ba5d4513ff97af4a2ff279) → `Released` |
| Dispute (escrow #2) | 4 XLM | Buyer disputed with a reason hash; arbiter split 75/25 | [`resolve`](https://stellar.expert/explorer/testnet/tx/8dd4e7274c81c62f2f416543dc34b6c05bf9a917d44b11c7a45feb32aca86a23) → `Split` |
| Arbiter disappears (escrow #3) | 2 XLM | Buyer disputed; 25s dispute window lapsed with arbiter silent; unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/31a668353218f1a7bd07c89aa6f4b416abd5bd4352c9315da37858033ae5646a) → `Split` 50/50 |

All four used v2 context-bound bundles and the same sample deliverable
(`examples/sample-report.md`, commitment `74fe0b01…`), so anyone can
recompute the hash. The 18 transactions are the total across the four
scenarios (4 + 4 + 5 + 5). This proof demonstrates the paths execute
on the current contract; it is not evidence of robustness.

## Links

- Repo: https://github.com/pikyoe/sealed-milestone
- Live proof viewer: https://pikyoe.github.io/sealed-milestone/web/
- Demo video: `sealed-milestone-demo.mp4` (local file, 2:59, 1920x1080, burned-in captions + `sealed-milestone-demo.srt`; upload and paste link here before submitting)
- Contract (testnet): `CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6`

## Honest limits

- Unaudited and testnet-only. No mainnet deployment, no real funds —
  this needs an audit before either.
- The contract cannot judge deliverable quality, and cannot verify a
  revealed bundle decrypts to the commitment. Buyer's
  verify-before-accept, review window, and arbiter cover the rest.
- The arbiter is trusted for disputed escrows only: named by seller at
  creation, accepted by buyer funding, able to split arbitrarily
  including collusively, unable to touch undisputed funds, 50/50
  timeout fallback if they vanish.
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

---

## Pre-submit checklist (internal — do not paste into the form)

Deadline: **30 Dec 2026, 03:00 WIB**. Nothing below is done until it's
checked here.

- [x] Record the demo video from `docs/DEMO.md` — done 2026-12-21:
      `sealed-milestone-demo.mp4`, 2:59, 1920x1080, female narration,
      burned-in captions + sidecar .srt, 4 scenarios / 18 txs.
      Still to do: upload it and paste the link into Links above.
- [x] Watch/verify the recording: frames checked at 0:05/1:30/2:00/2:50
      (readable text + captions, hashes legible, no secrets or
      notifications); ffprobe 178.5s, 1920x1080, AAC narration.
- [ ] Push the latest docs (README, `docs/DEMO.md`) to
      github.com/pikyoe/sealed-milestone and confirm the repo is public.
- [ ] Open every link above in a private/incognito window: repo, live
      viewer, deploy tx, and the four final-tx explorer links. Confirm
      the viewer shows escrows #0/#1/#2/#3 at 5/3/4/2 XLM.
- [ ] Confirm `proof.json` in the pushed repo is the current v2 run
      (escrow IDs 0, 1, 2, 3; 18 scenario txs).
- [ ] Re-run `npm test` (16 tests) and `cargo test -p sealed-milestone`
      (15 tests) on the exact commit being submitted.
- [x] Redeploy + fresh proof for v2 bundles / arbiter-timeout done
      2026-12-21 (contract above, 4 scenarios). GitHub Pages viewer
      still needs the push to show it.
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
