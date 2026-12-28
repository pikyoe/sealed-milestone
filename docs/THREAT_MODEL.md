# Threat model

Unaudited, testnet-only. This page states who can do what, what each
party risks, and where trust actually sits. The short version:
**non-custodial escrow with deterministic timeout settlement and
explicit arbitration authority** — not "trustless", not "private".

## Guarantees

- Funds move only through the contract's state transitions; there is
  **no admin key over non-disputed funds**, and the deployer has no
  privileged path.
- A deliverable matching the pre-funding commitment is the committed
  bytes; it cannot be swapped after funding. The current (v3)
  commitment is salted — `SHA-256(salt || plaintext)` with a 32-byte
  salt carried inside the encrypted payload — so the public commitment
  alone does not let an observer dictionary-guess a predictable
  deliverable. Legacy v1/v2 commitments were unsalted
  (`SHA-256(plaintext)`) and remain openable, with that guessing risk.
- Bundle contents are confidential to the buyer seal key; metadata
  (parties, amount, timing, hashes, dispute activity) is public.
- Silence has a predetermined outcome on every path, including a
  missing arbiter (below). Timeout execution is permissionless — anyone
  may *call* `claim_timeout` — but the beneficiary is fixed by state;
  the caller never receives the funds.
- Terminal states (`Released`, `Refunded`, `Split`, `Cancelled`) reject
  every further transition; no double settlement (tested).

## Non-guarantees

- Deliverable **quality, completeness, or truth** — the contract
  enforces hashes, deadlines, and splits only.
- **Sender authentication** of a bundle: anyone who knows the buyer's
  seal public key can seal a well-formed bundle to it (plain ECDH).
- That a revealed bundle decrypts to the commitment — the contract
  cannot check this. Only the buyer's verify-before-accept can.
- Arbiter correctness, availability of off-chain bundles, recovery of
  lost keys, or safety against undiscovered bugs. No audit has been
  done; testnet proof is a demonstration, not validation.

## Actors and abuse cases

| Threat | What happens / mitigation |
|---|---|
| Buyer copies deliverable, refuses to pay | Funds locked before reveal; buyer silence past review deadline releases to seller via `claim_timeout` |
| Buyer offline for the whole review window | Same path: seller is paid. The review window is the buyer's protection — choose it long enough. This default is deliberately seller-favoring, because the buyer already holds the deliverable |
| Seller takes funding, never reveals | Reveal deadline passes → permissionless refund to buyer |
| Seller reveals garbage ciphertext ("garbage reveal") | Contract marks `Revealed` — it cannot tell. Buyer `verify` fails the commitment check ⇒ dispute within the review window; arbiter splits, or the 50/50 fallback applies. A buyer who never verifies and lets the window lapse pays for garbage |
| Seller swaps deliverable after funding | Plaintext won't hash to the pre-funding commitment; detected at verify |
| Bundle replayed into another escrow/parties | v2 context (escrow id, parties, hashes) is bound into HKDF info + GCM AAD; context mismatch or tampering fails decryption (tested). v1 bundles have no such binding |
| Buyer disputes in bad faith / griefing | Dispute is free to file; cost is locking the funds and facing the arbiter. By dispute time the buyer already holds the plaintext (they opened the bundle to decide) — a dispute decides *payment*, it cannot un-deliver content, and a bad-faith buyer keeps the work whatever the split. `reason_hash` is stored on-chain — it commits to a reason, it is not evidence and does not prove the reason true. The arbiter needs real evidence off-chain (next row) |
| Arbiter abuses power | Arbiter can split a *disputed* escrow arbitrarily (0–10000 bps). It cannot touch undisputed funds, create escrows, or change terms. There is no appeal |
| Arbiter colludes with one side | Possible; the split will favor that side. Mitigation is consent, not identity: the seller proposes the arbiter at creation and the buyer explicitly consents at funding — `fund(expected_arbiter)` rejects a mismatch with the stored arbiter, so the arbiter cannot be swapped between creation and funding. Distinct seller/buyer/arbiter addresses are enforced, but a distinct address does not prove independence: one person can control several addresses |
| Arbiter disappears | **Liveness fallback:** if a dispute is unresolved `dispute_window` after filing (CLI default 14 days), anyone may `claim_timeout` for a neutral 50/50 split (seller floor half, buyer remainder). Funds cannot lock forever. Trade-off: a bad-faith dispute plus a vanished arbiter still recovers half for the buyer |
| Who sets the arbiter | The seller proposes it at `create`; it is fixed for the escrow's life with no replacement path. The buyer consents explicitly at funding by naming `expected_arbiter` — funding reverts if it differs from the stored arbiter, so consent is to a specific arbiter, not to whatever the escrow happens to contain |
| What evidence can an arbiter actually check | Off-chain only; the contract stores hashes, not evidence, and the reason hash is not proof. To judge, the arbiter needs either the sealed bundle plus the buyer's seal key (open it and check the plaintext against the commitment/terms), or the plaintext + commitment salt + the on-chain commitment/terms directly. Handing over a seal key exposes that buyer's bundles, so the plaintext+salt route is preferable when only one deliverable is in question |
| Commitment dictionary-guessing | v3 salted commitment (above) blocks guessing from the public hash while the salt stays secret inside the encrypted payload; the seller must keep the salt until reveal. Legacy v1/v2 unsalted commitments do not have this protection |
| Bundle intercepted in transit | X25519 ephemeral ECDH + HKDF-SHA256 + AES-256-GCM; only the buyer key opens it |
| Buyer seal key substituted | Seal keys are exchanged out of band and not registered on-chain. A substituted key redirects the deliverable — exchange keys over an authenticated channel |
| Buyer seal key lost/compromised | Lost: bundles unrecoverable, funds follow dispute/timeout paths. Compromised: that buyer's bundles are exposed (retroactively, if ciphertexts were stored publicly); funds are not directly at risk |
| Metadata analysis | Parties, amounts, timing, commitments, bundle hash, dispute existence are public forever. This is confidential-*content* escrow, not private escrow |
| Token misbehavior | Designed for SEP-41 `transfer` semantics; **demonstrated only with native XLM on testnet**. Fee-on-transfer, rebasing, pausable, or otherwise non-standard tokens are untested and may break conservation assumptions |
| Rounding in splits | Integer bps math, remainder to buyer; 50/50 fallback remainder to buyer; conservation tested |
| Archived state | Persistent TTL extended ~60 days on every write. Escrows with deadlines beyond that horizon are out of scope |
| Deadline races | Deadlines are strict: actions are allowed *at* the deadline second; timeouts unlock one second after. After the review deadline, `accept` and `claim_timeout` race — first transaction wins, both pay the seller |

## Dispute design, stated plainly

- A dispute can only be filed after reveal, so **the buyer already
  holds the plaintext** when they dispute. Disputing cannot claw back
  the content; it only contests payment. Sellers should price that in:
  the protection is that funds were locked before reveal, not that a
  disputing buyer can be made to un-see the work.
- The on-chain `reason_hash` commits the buyer to a stated reason. It
  is **not evidence** and proves nothing about the deliverable.
- Evidence is off-chain: the arbiter needs the sealed bundle + the
  buyer's seal key, or plaintext + salt + commitment/terms, to check
  what was actually delivered against what was committed and agreed.
- If the arbiter never resolves within `dispute_window`, anyone may
  `claim_timeout` for a neutral **50/50 split** — including when the
  dispute was filed in bad faith. That is the deliberate price of
  guaranteeing funds can never lock forever.
- Arbiter consent is explicit: seller proposes at `create`, buyer
  names `expected_arbiter` at `fund`, mismatch reverts. Distinct
  addresses are enforced; independence is not provable on-chain.

## Bundle transport interface

Transport is defined, minimal, and off-chain by design:

- The bundle is a single JSON file (format in CRYPTO_SPEC.md). It may
  travel by any channel the parties already trust for delivery — email,
  IPFS, agent message, direct file transfer. Confidentiality does not
  depend on the channel; availability and receipt do.
- `reveal` anchors `bundleHash` + timestamp on-chain. That proves which
  ciphertext the seller claims to have sent, and starts the review
  clock. It does **not** prove the buyer received the file.
- If the buyer never receives a bundle matching the anchored hash,
  their remedy is to dispute within the review window. Sellers should
  therefore deliver through a channel with its own delivery evidence,
  and buyers should dispute immediately if the file does not arrive.
- Do not post bundles to permanent public storage unless retroactive
  exposure on key compromise is acceptable.

## Mainnet-readiness / audit list

Before any real funds, at minimum:

1. Independent audit of the contract and of the bundle composition
   (sender authentication, e.g. seller-signed bundles, is the known
   design gap to close or explicitly accept).
2. Fuzz/property tests on split math and state transitions; auth-failure
   tests per transition (current tests mock auth).
3. A second SEP-41 asset demonstrated end-to-end (e.g. USDC SAC), plus
   a decision on non-standard tokens.
4. Arbiter selection/reputation story, dispute evidence workflow, and a
   decision on dispute filing cost.
5. Seal-key registration bound to Stellar accounts, so key substitution
   is detectable on-chain.
6. Resource/cost profiling on mainnet parameters, TTL policy for
   long-lived escrows, and an incident/upgrade story (currently: none —
   no admin key also means no patch path).
