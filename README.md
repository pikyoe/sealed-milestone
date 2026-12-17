# SealedMilestone

**Escrow for confidential digital deliverables on Stellar.**
Commit the hash, fund the escrow, reveal a sealed bundle — silence
releases or refunds automatically.

[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar_testnet-blue)](https://stellar.expert/explorer/testnet/tx/bdde41935bc2dd9169c8bc128edafcbdfa39d557479d749f2507b33a629494cf)
[![Status: unaudited](https://img.shields.io/badge/status-unaudited-red)](#security-notes)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Built for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

- **Live proof viewer:** https://pikyoe.github.io/sealed-milestone/web/
- **Demo script (2–3 min):** [docs/DEMO.md](docs/DEMO.md)
- **Contract (testnet):** `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`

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
2. **Fund** — the buyer locks XLM, USDC, or any SEP-41 token in the
   contract, against that commitment.
3. **Reveal** — the seller sends a sealed bundle (X25519 + HKDF-SHA256 +
   AES-256-GCM, encrypted to the buyer only). Its hash is anchored
   on-chain and the review window starts.
4. **Accept / dispute** — the buyer opens the bundle, verifies the
   plaintext hashes to the commitment, then accepts or disputes with a
   reason hash recorded on-chain.
5. **Silence settles** — buyer ghosts past the review deadline → the
   seller is paid. Seller never reveals before the reveal deadline → the
   buyer is refunded. Both go through `claim_timeout`, which anyone may
   call; no one's cooperation is required. An arbiter exists for one job
   only: splitting a disputed escrow.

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
every further transition — no double settlement. There is no admin key:
nobody, including the deployer, can move escrowed funds outside these
transitions.

## Testnet proof

Real transactions on Stellar testnet, not a simulation. Contract
`CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`, deployed in
tx [`bdde4193…`](https://stellar.expert/explorer/testnet/tx/bdde41935bc2dd9169c8bc128edafcbdfa39d557479d749f2507b33a629494cf).
All three scenarios used the same deliverable,
[`examples/sample-report.md`](examples/sample-report.md), whose SHA-256
commitment is
`74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416`
(check it yourself: `sha256sum examples/sample-report.md`).

| Scenario | Escrow | Amount | What happened | Final tx | Result |
|---|---|---|---|---|---|
| Happy path | #0 | 5 XLM | create → fund → reveal → buyer opened bundle, commitment verified → accept | [`accept`](https://stellar.expert/explorer/testnet/tx/31bc0b824e07b55f5cdb4f1479cb663395002bece9b8326046f91ac2be56a0b0) | `Released` |
| Buyer ghosting | #1 | 3 XLM | create → fund → reveal → 25s review window lapsed in silence → third party called `claim_timeout` | [`claimTimeout`](https://stellar.expert/explorer/testnet/tx/3d5145c44a97edf6a98c26996708132e518e35e63f117b4479b60571c8f045c5) | `Released` |
| Dispute | #2 | 4 XLM | create → fund → reveal → buyer disputed with reason hash → arbiter resolved 7500 bps to seller | [`resolve`](https://stellar.expert/explorer/testnet/tx/103c6a318890462db09b1acc388ae587e9d022518776c52b2cc00137916636fd) | `Split` (75/25) |

Every transaction in each scenario — create, fund, reveal, and the rest —
is listed in [`proof.json`](proof.json), and the
[live viewer](https://pikyoe.github.io/sealed-milestone/web/) renders
them all with explorer links. Deployment details (deployer, Wasm hash,
upload tx) are in [`deployment.json`](deployment.json).

## Architecture

Three layers, each doing only what it's good at:

1. **Commitment (hash)** — `SHA-256(deliverable)` and `SHA-256(terms)`
   recorded on-chain before funding. The deliverable cannot be swapped
   after the buyer pays in; the terms cannot be rewritten.
2. **Sealed bundle (off-chain crypto)** — the deliverable encrypted to
   the buyer's X25519 key (HKDF-SHA256 + AES-256-GCM, fresh ephemeral
   key per bundle). Only the buyer can open it, and opening verifies the
   plaintext against the commitment. The bundle itself travels however
   the parties like — email, IPFS, an agent message; only its hash is
   anchored on-chain.
3. **Escrow (Soroban contract)** — custody of any SEP-41 token,
   deadlines, dispute splits in basis points, permissionless timeout
   settlement, events. The contract never sees plaintext.

Why Stellar: the SEP-41 interface makes the escrow asset-agnostic with a
single `transfer` call, `require_auth` gives clean per-role
authorization, and ~5s finality with sub-cent fees keeps small
milestones economical. More detail in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it

Prerequisites: Node 22+ for the JS side; Rust stable with the
`wasm32v1-none` target and Stellar CLI 30+ only if you want to build or
redeploy the contract.

```sh
npm install
npm test                        # JS crypto tests — 5 tests
cargo test -p sealed-milestone  # contract tests — 11 tests
```

The contract tests cover the state machine, deadline enforcement,
double-settlement rejection, split rounding, and fund conservation
across concurrent escrows. The JS tests cover seal/open round-trips and
commitment verification.

Reproduce the testnet proof (creates fresh Friendbot-funded accounts and
runs all three scenarios; takes a couple of minutes, including a real
32s wait for the ghosting scenario's review window):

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

# Seller: seal the deliverable to the buyer's public key.
# Prints the commitment and bundle hash.
node src/cli.mjs seal --file report.md --buyer-seal-pubkey <b64> --out bundle.json

# Seller: create the escrow (amount in base units — 50000000 stroops = 5 XLM)
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs create \
  --buyer G... --arbiter G... --amount 50000000 \
  --commitment <sha256> --terms examples/terms.md

# Buyer: fund it. Seller: reveal (anchors the bundle hash, starts review).
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs fund   --id 0
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs reveal --id 0 --bundle bundle.json

# Buyer: open the bundle and verify it against the on-chain commitment
BUYER_SEAL_PRIVATE_KEY=<b64> node src/cli.mjs open \
  --bundle bundle.json --commitment <sha256>

# Then one of: accept, dispute, or — after a deadline — anyone's timeout
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs accept  --id 0
CONTRACT_ID=C... BUYER_SECRET=S...  node src/cli.mjs dispute --id 0 --reason reason.md
CONTRACT_ID=C... ARBITER_SECRET=S... node src/cli.mjs resolve --id 0 --seller-bps 7500
CONTRACT_ID=C... KEEPER_SECRET=S... node src/cli.mjs timeout --id 0

# Inspect an escrow at any point
CONTRACT_ID=C... node src/cli.mjs status --source G... --id 0
```

Deadlines are adjustable at creation (`--fund-in`, `--reveal-in`,
`--review-window`, all in seconds) and the token defaults to the testnet
XLM SAC (`--token` for anything else SEP-41).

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
- **The arbiter is trusted, narrowly.** It can split a disputed escrow
  in any proportion. It cannot touch an undisputed escrow, and there is
  no admin key behind it.
- **Metadata is public.** Parties, amount, and timing are on-chain for
  anyone to see. Deliverable content never touches the chain.
- **Bundle transport is out of scope.** The bundle is encrypted to the
  buyer, so interception doesn't expose content — but delivering it
  (email, IPFS, agent message) and proving the buyer *received* it is
  the parties' problem. What the chain anchors is the bundle hash and
  the reveal timestamp.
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
src/demo.mjs                  the three testnet scenarios; writes proof.json
src/deploy.mjs                testnet deployment; writes deployment.json
web/index.html                static explainer + commitment calculator + proof viewer
examples/                     sample-report.md (the demo deliverable), terms.md
docs/ARCHITECTURE.md          design, state machine, trust model
docs/THREAT_MODEL.md          threats, mitigations, known limits
docs/DEMO.md                  2–3 minute demo script for judges
proof.json                    every transaction hash from the testnet run
deployment.json               contract ID, deployer, Wasm hash, deploy tx
```

## Roadmap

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
