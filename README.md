# SealedMilestone

**Escrow for confidential-content digital deliverables on Stellar**
(bundle contents sealed; metadata public). Commit the hash, fund the
escrow, reveal a sealed bundle — silence releases or refunds
automatically. **Unaudited, testnet only.**

[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar_testnet-blue)](https://stellar.expert/explorer/testnet/tx/6a431dca3f6f66348c38d570c2c1dbd3818042e9967f4d88771452d5e9b76435)
[![Status: unaudited](https://img.shields.io/badge/status-unaudited-red)](#security-notes)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Built for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

- **Live proof viewer:** https://pikyoe.github.io/sealed-milestone/web/
- **Demo script (2–3 min):** [docs/DEMO.md](docs/DEMO.md)
- **Contract (testnet):** `CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6`

> Per-request payments let agents pay. SealedMilestone covers the other
> half: negotiated, confidential work where *showing the deliverable* is
> the risk.

## The problem

Security reports, audits, research, datasets, and agent deliverables
share a two-sided trust problem:

- The buyer can copy the work, then refuse to pay — "not valid", or
  simple ghosting after triage asks for the full report.
- The seller won't show the work before payment is guaranteed.

Neither side can move first safely. SealedMilestone removes the need to:
the buyer funds against a hash, the seller reveals into encryption only
the buyer can open, and if either side goes silent, the contract settles
on its own.

## How it works

1. **Commit** — the seller records `SHA-256(deliverable)` and
   `SHA-256(terms)` in a Soroban escrow. Nothing is revealed, and the
   deliverable can't be swapped afterwards.
2. **Fund** — the buyer locks the escrow asset in the contract, against
   that commitment. SEP-41-compatible by design; demonstrated with
   native XLM on testnet, other assets untested.
3. **Reveal** — the seller sends a sealed bundle (X25519 + HKDF-SHA256 +
   AES-256-GCM, encrypted to the buyer only). Its hash is anchored
   on-chain and the review window starts.
4. **Verify, then accept / dispute** — the buyer opens the bundle and
   verifies the plaintext hashes to the on-chain commitment *before*
   accepting (`cli.mjs verify`, or guarded `accept --bundle …`). The
   contract cannot check this: a garbage bundle still counts as
   "revealed" on-chain, and only the buyer's check catches it. Dispute
   stores a reason hash — a commitment to a reason, not proof of it.
5. **Silence settles** — buyer ghosts past the review deadline → seller
   is paid. Seller never reveals → buyer is refunded. Both go through
   `claim_timeout`: anyone may *execute* it, but the beneficiary is
   fixed by state and never the caller. An arbiter exists for one job
   only: splitting a disputed escrow. If the arbiter never resolves
   within `dispute_window` (default 14 days), the same path splits
   50/50, so a missing arbiter cannot lock funds forever.

### State machine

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

Terminal states (`Released`, `Refunded`, `Split`, `Cancelled`) reject
every further transition — no double settlement. There is no admin key
over non-disputed funds. The arbiter's split power over a disputed
escrow is explicit trusted authority — see
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Testnet proof

Real transactions on Stellar testnet, not a simulation. Contract
`CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6`, deployed in
tx [`6a431dca…`](https://stellar.expert/explorer/testnet/tx/6a431dca3f6f66348c38d570c2c1dbd3818042e9967f4d88771452d5e9b76435).
All four scenarios used v2 context-bound bundles and the same deliverable, the same deliverable,
[`examples/sample-report.md`](examples/sample-report.md), whose SHA-256
commitment is
`74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416`
(check it yourself: `sha256sum examples/sample-report.md`).

| Scenario | Escrow | Amount | What happened | Final tx | Result |
|---|---|---|---|---|---|
| Happy path | #0 | 5 XLM | create → fund → reveal → buyer verified v2 bundle hash/context/commitment → accept | [`accept`](https://stellar.expert/explorer/testnet/tx/d88cd825752b3237bcf88821abecb3f8216e1fe9aa4759aa1c1c8466f78199af) | `Released` |
| Buyer ghosting | #1 | 3 XLM | create → fund → reveal → 25s review window lapsed in silence → unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/d7e7cae5fc7616beee85640e24d1d1894aec577f80ba5d4513ff97af4a2ff279) | `Released` |
| Dispute | #2 | 4 XLM | create → fund → reveal → buyer verified bundle, disputed with stored reason hash → arbiter resolved 7500 bps to seller | [`resolve`](https://stellar.expert/explorer/testnet/tx/8dd4e7274c81c62f2f416543dc34b6c05bf9a917d44b11c7a45feb32aca86a23) | `Split` (75/25) |
| Arbiter disappears | #3 | 2 XLM | create → fund → reveal → buyer disputed → 25s dispute window lapsed, arbiter silent → unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/31a668353218f1a7bd07c89aa6f4b416abd5bd4352c9315da37858033ae5646a) | `Split` (50/50) |

The 18 transactions are the total across the four scenarios (4 + 4 +
5 + 5), not one happy path. Every transaction is listed in
[`proof.json`](proof.json), and the
[live viewer](https://pikyoe.github.io/sealed-milestone/web/) renders
them all with explorer links. Deployment details are in
[`deployment.json`](deployment.json). This proof demonstrates the
paths execute; it is not evidence of robustness.


## Architecture

Three layers, each doing only what it's good at:

1. **Commitment (hash)** — `SHA-256(deliverable)` and `SHA-256(terms)`
   recorded on-chain before funding. The deliverable cannot be swapped
   after the buyer pays in; the terms cannot be rewritten.
2. **Sealed bundle (off-chain crypto)** — encrypted to the buyer's
   X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral key per
   bundle; v2 binds escrow/parties/hashes into KDF + AEAD). Only the
   buyer can open it; opening verifies the commitment. The bundle is a
   JSON file over any channel; its hash is anchored at reveal, proving
   which ciphertext was claimed sent, not receipt. Exact construction:
   [docs/CRYPTO_SPEC.md](docs/CRYPTO_SPEC.md).
3. **Escrow (Soroban contract)** — custody, deadlines, dispute splits,
   permissionless timeout settlement, events. Never sees plaintext.

Why Stellar: encryption provides confidentiality, Soroban provides
settlement enforcement. SEP-41 gives one `transfer` interface
(demonstrated XLM testnet only), `require_auth` gives per-role
authorization, fast finality and low fees keep small milestones
economical — exact mainnet costs unprofiled, no fee figure claimed.
More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it

Prerequisites: Node 22+ for the JS side; Rust stable with the
`wasm32v1-none` target and Stellar CLI 30+ only if you want to build or
redeploy the contract.

```sh
npm install
npm test                        # JS crypto tests — 16 tests
cargo test -p sealed-milestone  # contract tests — 15 tests
```

The contract tests cover the state machine, deadline boundaries
(strictly-after timeouts), double-settlement rejection, split rounding,
arbiter-timeout fallback, invalid splits/amounts/windows, and fund
conservation. Auth-failure tests are not included (tests mock auth).
JS tests cover round-trips, v1 compatibility, v2 context binding and
replay rejection, tamper cases, garbage-reveal detection, and a
known-answer vector.

Reproduce the testnet proof (creates fresh Friendbot-funded accounts and
runs all four scenarios; takes a few minutes, including real
32s waits for the ghosting review window and arbiter-dispute window):

```sh
stellar contract build --package sealed-milestone
node src/deploy.mjs             # deploy your own instance to testnet
CONTRACT_ID=<from deployment.json> node src/demo.mjs
```

⚠️ `src/demo.mjs` **overwrites `proof.json`** with the new run's parties,
hashes, and escrow IDs. Back it up first if you want to keep the
published proof: `cp proof.json proof.backup.json`.

### CLI

One escrow, step by step. Secrets come from environment variables only,
never from arguments:

```sh
# Buyer side, once: a keypair for receiving sealed bundles
node src/cli.mjs seal-keygen

# Seller: seal to the buyer's public key. Context flags produce a v2
# bundle bound to that escrow/parties. Prints commitment + bundleHash.
node src/cli.mjs seal --file report.md --buyer-seal-pubkey <b64> --out bundle.json \
  --escrow-id 0 --seller G... --buyer G... --terms-hash <sha256-of-terms>

# Seller: create the escrow (amount in base units — 50000000 stroops = 5 XLM)
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs create \
  --buyer G... --arbiter G... --amount 50000000 \
  --commitment <sha256> --terms examples/terms.md

# Buyer: fund it. Seller: reveal (anchors the bundle hash, starts review).
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs fund   --id 0
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs reveal --id 0 --bundle bundle.json

# Buyer: VERIFY BEFORE ACCEPT (exit 1 = dispute, do not accept).
BUYER_SEAL_PRIVATE_KEY=<b64> node src/cli.mjs verify \
  --bundle bundle.json --commitment <sha256> \
  --escrow-id 0 --seller G... --buyer G... --terms-hash <sha256-of-terms>

# Accept (guarded form re-verifies first and aborts on failure)
CONTRACT_ID=C... BUYER_SEAL_PRIVATE_KEY=<b64> BUYER_SECRET=<redacted> \
  node src/cli.mjs accept --id 0 --bundle bundle.json --commitment <sha256>
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs dispute --id 0 --reason reason.md
CONTRACT_ID=C... ARBITER_SECRET=S... node src/cli.mjs resolve --id 0 --seller-bps 7500
CONTRACT_ID=C... KEEPER_SECRET=S... node src/cli.mjs timeout --id 0

# Inspect an escrow at any point
CONTRACT_ID=C... node src/cli.mjs status --source G... --id 0
```

Deadlines are adjustable at creation (`--fund-in`, `--reveal-in`,
`--review-window`, `--dispute-window`, seconds; dispute window defaults
to 14 days) and the token defaults to the testnet XLM SAC (`--token`
for another SEP-41 asset — untested beyond XLM).

### Web

[`web/index.html`](web/index.html) is a single static page: it explains
the flow, computes commitments locally in the browser (nothing is
uploaded), and renders `proof.json` with explorer links. Live at
https://pikyoe.github.io/sealed-milestone/web/ — or serve the repo root
locally (`python3 -m http.server 8000`, then
`http://localhost:8000/web/`; a plain `file://` open won't load the
proof section, since it fetches `../proof.json`).

## Security notes

Honest version, from [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md):

- **Unaudited, testnet only. Do not use with real funds.** No external
  audit, no mainnet deployment.
- **The contract cannot judge quality.** It enforces hashes, deadlines,
  and splits. Whether the deliverable is *good* is the buyer's review
  window and, on dispute, the arbiter's call.
- **The arbiter is trusted, narrowly.** Named by the seller at
  creation, accepted by the buyer funding, fixed thereafter; can split
  a disputed escrow arbitrarily including collusively; cannot touch
  undisputed funds; dispute-window timeout splits 50/50 if they vanish.
- **Metadata is public.** Parties, amount, timing, hashes, dispute
  activity. Bundle contents never touch the chain. Confidential
  contents, public metadata.
- **No sender authentication.** Anyone with the buyer's seal public
  key can seal a bundle to it; garbage reveals are caught only by
  verify-before-accept.
- **Bundle transport is a defined off-chain interface**: JSON file,
  any channel, hash anchored at reveal, receipt not proven.
  Non-arrival ⇒ dispute within the review window.
- **Keys are your problem, as usual.** A compromised buyer seal key
  exposes that buyer's bundles (not funds). A compromised Stellar secret
  is a compromised account.
- Mitigations that are in place and tested: commitment binding before
  funding, terminal states rejecting re-settlement, integer basis-point
  split math with the remainder to the buyer, and persistent-storage TTL
  extension (~60 days) on every write so escrows don't get archived out
  from under the parties.

## Layout

```
contracts/sealed-milestone/   Soroban escrow contract (Rust, soroban-sdk 30)
src/seal.mjs                  X25519/HKDF/AES-GCM sealed bundles + commitments
src/client.mjs                Soroban RPC client
src/cli.mjs                   command-line interface (above)
src/demo.mjs                  the four testnet scenarios; writes proof.json
src/deploy.mjs                testnet deployment; writes deployment.json
web/index.html                static explainer + commitment calculator + proof viewer
examples/                     sample-report.md (the demo deliverable), terms.md
docs/ARCHITECTURE.md          design, state machine, trust model
docs/CRYPTO_SPEC.md           exact bundle construction + test vector
docs/THREAT_MODEL.md          threats, guarantees, mainnet-readiness list
docs/DEMO.md                  2–3 minute demo script for judges
proof.json                    every transaction hash from the testnet run
deployment.json               contract ID, deployer, Wasm hash, deploy tx
```

## Roadmap

- Redeploy with v2 bundles + arbiter-timeout fallback and re-run the
  testnet proof, so deployed code matches this source.
- Seller-signed bundles (sender authentication) and seal-key
  registration bound to Stellar accounts.
- USDC pilot on mainnet with agent-market sellers, after an audit.
- Multi-milestone escrows: one commitment per milestone, released in
  stages instead of all-or-nothing.
- Verifier attestations: a third party (or an x402-gated automated
  checker) attests the deliverable reproduces, feeding the dispute path
  evidence instead of opinion.
- Reputation receipts: settled escrows as portable, on-chain proof that
  a seller delivered and a buyer paid.

## License

MIT — see [LICENSE](LICENSE).
