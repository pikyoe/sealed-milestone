# SealedMilestone

**Escrow for confidential digital deliverables on Stellar.**
Commit the hash, fund the escrow, reveal a sealed bundle — silence
releases or refunds automatically.

Built for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

> x402 makes agents able to pay. SealedMilestone makes researchers and
> agents willing to hand over valuable work before payment can be stolen
> or held hostage.

## The problem
Security reports, audits, research, datasets, and agent deliverables share
a two-sided trust problem: the buyer can copy the work and refuse to pay;
the seller will not show the work before payment is guaranteed. Triage
ghosting and "send the full report first" are everyday versions of this.

## How it works
1. **Commit** — seller records `SHA-256(deliverable)` + `SHA-256(terms)`
   in a Soroban escrow. Nothing is revealed.
2. **Fund** — buyer locks XLM/USDC (any SEP-41 token) in the contract.
3. **Reveal** — seller sends an X25519 + AES-256-GCM sealed bundle
   (encrypted to the buyer only); its hash is anchored on-chain and the
   review window starts.
4. **Accept / dispute** — buyer opens the bundle, verifies the plaintext
   hashes to the commitment, then accepts or disputes with a reason hash.
5. **Silence settles** — buyer ghosts past the review deadline → seller is
   paid. Seller never reveals → buyer is refunded. Both are permissionless
   (`claim_timeout`, anyone may call). An arbiter only splits disputes.

## Testnet proof (real transactions)
Contract: `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT`
(deploy tx `bdde41935bc2dd9169c8bc128edafcbdfa39d557479d749f2507b33a629494cf`)

Three scenarios ran end-to-end on Stellar testnet — see
[`proof.json`](proof.json) for every transaction hash:
- **Happy path** (5 XLM): create → fund → reveal → bundle opened and
  commitment verified → accept → `Released`
- **Buyer ghosting** (3 XLM): reveal, 25s review window lapses, keeper
  calls `claim_timeout` → `Released`
- **Dispute** (4 XLM): dispute → arbiter resolves 75/25 → `Split`

Verify any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`.

## Run it
Prerequisites: Node 22+, Rust stable (≥1.91) with `wasm32v1-none`,
Stellar CLI 30+.

```sh
npm install
npm test                                   # JS crypto tests (5)
cargo test -p sealed-milestone             # contract tests (11)
stellar contract build --package sealed-milestone
node src/deploy.mjs                        # deploy to testnet
CONTRACT_ID=<from deployment.json> node src/demo.mjs   # 3 scenarios + proof.json
```

### CLI
Secrets via environment only, never arguments:
```sh
node src/cli.mjs seal-keygen
node src/cli.mjs seal --file report.md --buyer-seal-pubkey <b64> --out bundle.json
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs create \
  --buyer G... --arbiter G... --amount 50000000 \
  --commitment <sha256> --terms examples/terms.md
CONTRACT_ID=C... BUYER_SECRET=S... node src/cli.mjs fund --id 0
CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs reveal --id 0 --bundle bundle.json
BUYER_SEAL_PRIVATE_KEY=<b64> node src/cli.mjs open --bundle bundle.json --commitment <sha256>
CONTRACT_ID=C... BUYER_SECRET=S... node src/cli.mjs accept --id 0   # or dispute
CONTRACT_ID=C... KEEPER_SECRET=S... node src/cli.mjs timeout --id 0 # after deadline
```

### Web
`web/index.html` — static page: explains the flow, computes commitments
locally, renders `proof.json` with explorer links.

## Layout
- `contracts/sealed-milestone/` — Soroban contract (Rust, soroban-sdk 30)
- `src/seal.mjs` — X25519/HKDF/AES-GCM sealed bundles + commitments
- `src/client.mjs` — Soroban RPC client
- `src/cli.mjs`, `src/demo.mjs`, `src/deploy.mjs`
- `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `RESEARCH.md`

## Status
Unaudited, testnet only. Do not use with real funds. Metadata (parties,
amount, timing) is public; deliverable content never touches the chain.

## License
MIT
