# SealedMilestone

**Escrow for confidential-content digital deliverables on Stellar**
(bundle contents sealed; metadata public). Commit the hash, fund the
escrow, reveal a sealed bundle — silence releases or refunds
automatically. **Unaudited, testnet only.**

[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar_testnet-blue)](https://stellar.expert/explorer/testnet/tx/efdc5793e5322ccf97b3afd702ac7142f90163a89b87ca4c51e914645477152a)
[![Status: unaudited](https://img.shields.io/badge/status-unaudited-red)](#security-notes)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Built for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

- **Live proof viewer:** https://pikyoe.github.io/sealed-milestone/web/
- **Demo script (2–3 min):** [docs/DEMO.md](docs/DEMO.md)
- **Contract (testnet):** `CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY`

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

1. **Commit** — the seller records `SHA-256(salt || deliverable)` (fresh 32-byte salt, secret until reveal, delivered inside the sealed bundle) and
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
`CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY`, deployed in
tx [`efdc5793…`](https://stellar.expert/explorer/testnet/tx/efdc5793e5322ccf97b3afd702ac7142f90163a89b87ca4c51e914645477152a).
All four scenarios used v3 bundles (salted commitments, fresh salt per
escrow, buyer arbiter-consent funding, chain-bound verification) and
the same deliverable, [`examples/sample-report.md`](examples/sample-report.md).
Its plaintext SHA-256 is
`74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416`
(`sha256sum examples/sample-report.md`) — that is **not** the on-chain
commitment anymore: each escrow committed `SHA-256(salt || deliverable)`
with a different secret salt (happy-path commitment
`e43c98b82c2277f125372598778cf96f6804b0dc4a18e809bf3993037eae15fb`;
all four in [`proof.json`](proof.json)), so the sample cannot be
guessed from chain data and the escrows are not linkable by hash.

| Scenario | Escrow | Amount | What happened | Final tx | Result |
|---|---|---|---|---|---|
| Happy path | #0 | 5 XLM | create → fund → reveal → demo script verified v3 bundle vs on-chain escrow (self-reported) → accept | [`accept`](https://stellar.expert/explorer/testnet/tx/89c10e09b64a2bddacc506ddd31472a0d126d268ddedb85588da4fda52578d9c) | `Released` |
| Buyer ghosting | #1 | 3 XLM | create → fund → reveal → 25s review window lapsed in silence → unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/71fa5e9ba1597126b21634cb7341a48ea08e57cf16c2bd885d6faade58a61e6b) | `Released` |
| Dispute | #2 | 4 XLM | create → fund → reveal → buyer disputed with stored reason hash → arbiter resolved 7500 bps to seller | [`resolve`](https://stellar.expert/explorer/testnet/tx/fcb34494360d6fde751d505734eb7aab8c2860b8c47b6c4932d0d521a62d4525) | `Split` (75/25) |
| Arbiter disappears | #3 | 2 XLM | create → fund → reveal → buyer disputed → 25s dispute window lapsed, arbiter silent → unrelated keeper called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/6de6f5d03be225c589f0e19a78a0d1fe3de910c00f87032beb55c811eebc16a6) | `Split` (50/50) |

The 18 transactions are the total across the four scenarios (4 + 4 +
5 + 5), not one happy path. Every transaction is listed in
[`proof.json`](proof.json), and the
[live viewer](https://pikyoe.github.io/sealed-milestone/web/) renders
them all with explorer links. Deployment details are in
[`deployment.json`](deployment.json). This proof demonstrates the
paths execute; it is not evidence of robustness.


## Architecture

Three layers, each doing only what it's good at:

1. **Commitment (hash)** — `SHA-256(salt || deliverable)` (salt secret until reveal, inside the bundle) and `SHA-256(terms)`
   recorded on-chain before funding. The deliverable cannot be swapped
   after the buyer pays in; the terms cannot be rewritten.
2. **Sealed bundle (off-chain crypto)** — encrypted to the buyer's
   X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral key per
   bundle; v3 binds escrow/parties/hashes into KDF + AEAD and carries the commitment salt inside the ciphertext). Only the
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
npm test                        # JS crypto + CLI tests — 26 tests
cargo test -p sealed-milestone  # contract tests — 18 tests
```

The contract tests cover the state machine, deadline boundaries
(strictly-after timeouts), double-settlement rejection, split rounding,
arbiter-timeout fallback, invalid splits/amounts/windows, and fund
conservation. Auth-failure tests are not included (tests mock auth).
JS tests cover round-trips, v1/v2 legacy compatibility, v3 salted
commitments and context binding, replay rejection, tamper cases,
garbage-reveal detection, chain-bound bundle verification (anchored
bundle_hash / commitment / context mismatches), CLI commit/seal flow,
and known-answer vectors for v2 and v3.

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
never from arguments. Order matters: commit (salt) → create → fund with
explicit arbiter consent → seal with the salt → reveal → verify against
the chain → accept/dispute.

```sh
# Buyer side, once: a keypair for receiving sealed bundles
node src/cli.mjs seal-keygen

# Seller: fresh salt + salted commitment. Prints the commitment;
# writes the salt to commitment.json (mode 600). Keep the salt secret
# until reveal — it is delivered inside the sealed bundle.
node src/cli.mjs commit --file report.md --out commitment.json

# Seller: create the escrow (amount in base units — 50000000 stroops = 5 XLM)
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs create \
  --buyer G... --arbiter G... --amount 50000000 \
  --commitment <salted-commitment-from-commit> --terms examples/terms.md

# Buyer: fund it. The CLI prints the escrow (arbiter + windows) and
# refuses unless --expected-arbiter names the arbiter you accept;
# the contract enforces the same check on-chain.
CONTRACT_ID=C... BUYER_SECRET=S... node src/cli.mjs fund --id 0 \
  --expected-arbiter G...

# Seller: seal to the buyer's public key, bound to this escrow, with
# the commitment salt from commitment.json in env (never an argument).
COMMITMENT_SALT=<salt-from-commitment.json> node src/cli.mjs seal \
  --file report.md --buyer-seal-pubkey <b64> --out bundle.json \
  --escrow-id 0 --seller G... --buyer G... \
  --commitment <salted-commitment> --terms-hash <sha256-of-terms>

# Seller: reveal (CLI checks the bundle matches the escrow first,
# then anchors the bundle hash and starts the review window).
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs reveal --id 0 --bundle bundle.json

# Buyer: VERIFY BEFORE ACCEPT. Reads escrow #0 from the chain and
# compares commitment, context, and the anchored bundle_hash, then
# decrypts and checks the salted commitment. Exit 1 = dispute.
CONTRACT_ID=C... BUYER_SEAL_PRIVATE_KEY=<b64> BUYER_SECRET=S... \
  node src/cli.mjs verify --id 0 --bundle bundle.json

# Accept (guarded form re-verifies against the chain first)
CONTRACT_ID=C... BUYER_SEAL_PRIVATE_KEY=<b64> BUYER_SECRET=S... \
  node src/cli.mjs accept --id 0 --bundle bundle.json
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs dispute --id 0 --reason reason.md
CONTRACT_ID=C... ARBITER_SECRET=S... node src/cli.mjs resolve --id 0 --seller-bps 7500
CONTRACT_ID=C... KEEPER_SECRET=S... node src/cli.mjs timeout --id 0

# Inspect an escrow at any point
CONTRACT_ID=C... node src/cli.mjs status --source G... --id 0
```

Deadlines are adjustable at creation (`--fund-in`, `--reveal-in`,
`--review-window`, `--dispute-window`, seconds; windows are bounded
20s–30d on-chain, dispute window defaults to 14 days) and the token
defaults to the testnet XLM SAC (`--token` for another SEP-41 asset —
untested beyond XLM).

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
- **The arbiter is trusted, narrowly.** Proposed by the seller at
  creation, explicitly consented to by the buyer at funding
  (`fund(expected_arbiter)` rejects a mismatch), fixed thereafter; can
  split a disputed escrow arbitrarily including collusively; cannot
  touch undisputed funds; dispute-window timeout splits 50/50 if they
  vanish. Distinct seller/buyer/arbiter addresses are enforced, but a
  distinct address does not prove independence.
- **Disputes decide payment, not access.** By dispute time the buyer
  already holds the plaintext. The stored reason hash commits to a
  reason — it is not evidence. An arbiter needs actual evidence
  off-chain: the sealed bundle + the buyer's seal key, or plaintext +
  salt + commitment/terms. If the arbiter is absent past the dispute
  window, the fallback is a neutral 50/50 split.
- **Salted commitment (v3).** The current commitment is
  `SHA-256(salt || plaintext)` with a 32-byte salt inside the encrypted
  payload, secret until reveal, so a predictable deliverable cannot be
  dictionary-guessed from the public commitment. Legacy v1/v2 bundles
  used an unsalted commitment and can still be opened.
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
src/seal.mjs                  X25519/HKDF/AES-GCM sealed bundles + salted commitments
src/verify.mjs                chain-bound bundle-vs-escrow verification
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
