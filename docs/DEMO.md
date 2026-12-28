# Demo script — SealedMilestone (2–3 minutes)

For a Stellar Hacks: Full Orbit judge video or live walkthrough. The
recorded version below needs no wallet and sends no transactions: it uses
the live proof viewer plus the four escrows already settled on testnet.
A live re-run is optional and described at the end.

**Total runtime:** about 2:45 at a normal speaking pace.
**One rule:** if a page is slow, keep talking and move on. Never wait on a
spinner on camera — the fallback for each segment says what to do instead.

## Deterministic data (use exactly these)

| Thing | Value |
|---|---|
| Live viewer | https://pikyoe.github.io/sealed-milestone/web/ |
| Repo | https://github.com/pikyoe/sealed-milestone |
| Contract (testnet) | `CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY` |
| Deliverable used in all 4 scenarios | `examples/sample-report.md` (fictional security report) |
| Sample plaintext SHA-256 (NOT the commitment) | `74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416` |
| Happy-path salted commitment (escrow #0) | `e43c98b82c2277f125372598778cf96f6804b0dc4a18e809bf3993037eae15fb` |
| Scenario 1 | escrow #0, 5 XLM, happy path → `Released` |
| Scenario 2 | escrow #1, 3 XLM, buyer ghosting → `Released` via `claim_timeout` |
| Scenario 3 | escrow #2, 4 XLM, dispute → arbiter split 75/25 → `Split` |
| Scenario 4 | escrow #3, 2 XLM, arbiter disappears → dispute timeout 50/50 → `Split` |

Final transaction of each scenario (the ones you click on camera):

- Happy path, `accept`: https://stellar.expert/explorer/testnet/tx/89c10e09b64a2bddacc506ddd31472a0d126d268ddedb85588da4fda52578d9c
- Ghosting, `claimTimeout`: https://stellar.expert/explorer/testnet/tx/71fa5e9ba1597126b21634cb7341a48ea08e57cf16c2bd885d6faade58a61e6b
- Dispute, `resolve`: https://stellar.expert/explorer/testnet/tx/fcb34494360d6fde751d505734eb7aab8c2860b8c47b6c4932d0d521a62d4525
- Arbiter disappears, `claimTimeout`: https://stellar.expert/explorer/testnet/tx/6de6f5d03be225c589f0e19a78a0d1fe3de910c00f87032beb55c811eebc16a6

Every other transaction hash is in `proof.json` in the repo root, and the
viewer renders all of them with explorer links.

## Pre-flight (5 minutes before recording)

1. Open https://pikyoe.github.io/sealed-milestone/web/ in a clean browser
   window, zoom so the text is readable at video resolution, scroll back
   to the top. Confirm the **Testnet proof** section at the bottom has
   loaded (you should see the contract ID and four scenario headings).
   If it still says "Loading proof.json…", wait or reload now, not on camera.
2. In a second tab, open `examples/sample-report.md` from the repo and
   copy its full contents to the clipboard. Paste it into the viewer's
   textarea once and click **Compute commitment**: the calculator now
   generates a fresh random salt in the browser, so the output is a
   salted commitment and will **not** start with `74fe0b01` — that is
   the sample's plaintext hash, never the commitment. Check
   instead that both a commitment and a salt are shown, then clear the
   textarea. Segment 3 explains the difference on camera; do not try
   to force the old hash out of the calculator.
3. Pre-open the ghosting `claimTimeout` explorer link above in a third
   tab and let it load fully. Same for the dispute `resolve` link in a
   fourth tab. On camera you will switch to loaded tabs instead of
   waiting for the explorer — but still click the link in the viewer
   first if it loads fast (see segment 4).
4. Keep a terminal open in the repo root as a fallback, with this ready
   to run: `sha256sum examples/sample-report.md` (the sample plaintext
   hash `74fe0b01…`, deliberately not the salted commitment).
5. Silence notifications. Close anything with secrets in it — this demo
   needs none, so nothing sensitive should be on screen at all.

## Script

### 0:00–0:25 — The hook

**On screen:** viewer page, top. Cursor still.

> "A security researcher finds a critical bug. The buyer says: send the
> full report first, then we'll pay. If she sends it, they can copy it
> and ghost her. If she doesn't, there's no deal. That two-sided trust
> problem hits audits, research, datasets, and agent deliverables every
> day. SealedMilestone is an escrow on Stellar built for exactly this:
> work you must not show before payment is guaranteed."

### 0:25–0:50 — How it works

**Clicks:** scroll slowly through the **How it works** list, pausing on
steps 1, 3, and 5. Stop at **Try the commitment step**.

> "The seller commits a salted SHA-256 hash of the deliverable on-chain
> — nothing is revealed, and the salt stops anyone guessing a
> predictable report from the public hash. The buyer locks funds in a
> Soroban contract, explicitly consenting to the arbiter the seller
> proposed — funding rejects a different arbiter. Only
> then does the seller reveal, as an encrypted bundle that only the buyer
> can open. The buyer verifies it matches the original commitment before
> accepting — that check is theirs, because the contract can't see
> plaintext. Then accept, or dispute. And silence settles it: buyer
> ghosts, seller is paid; seller never reveals, buyer is refunded.
> Anyone can trigger those timeouts; the money goes to the party the
> deadline favors, never the caller."

### 0:50–1:15 — Commitment calculator

**Clicks:** click the textarea, paste the pre-copied
`sample-report.md`, click **Compute commitment**. Let both output lines
sit on screen: the salted commitment and the generated salt, with the
warning that the salt stays secret until reveal.

> "This is the commitment step, running locally in the browser — nothing
> is uploaded. The calculator generates a random salt and hashes salt
> plus text, so this commitment is different every run. The salt stays
> secret inside the encrypted bundle until reveal, and the seller has
> to keep it safe — verifying later needs the salt and the text
> together. The four escrows I'm about to show you each committed a
> different salted hash of this same report — escrow zero's starts
> e43c98b8 — so nobody could guess the report from chain data, and the
> buyer funded against a hash without ever seeing it."

**Fallback:** if the calculator does not render, don't debug on camera.
Switch to the terminal, run `sha256sum examples/sample-report.md`, and
say: "That's the plaintext hash — the on-chain commitment is salted,
so it looks nothing like this." Then
move on.

### 1:15–1:45 — Proof: happy path and buyer ghosting

**Clicks:** scroll to **Testnet proof**. Point at the contract ID, then
the first two headings: `happy-path — escrow #0, 5 XLM` and
`buyer-ghosting-auto-release — escrow #1, 3 XLM`. Click the
`claimTimeout:` link under escrow #1. If the explorer loads within a few
seconds, let it; otherwise switch to the pre-loaded tab from pre-flight.

> "This isn't a mockup — four escrows already ran end-to-end on Stellar
> testnet, against this contract. Escrow zero: five XLM, the buyer opened
> the bundle, verified it against the commitment — that verification is
> reported by our own demo script, not independently attested — accepted,
> and the seller was paid. Escrow one is the interesting one: three XLM, the
> seller revealed, and the buyer went silent. The review window was
> twenty-five seconds for the demo. When it lapsed, a third party — not
> the seller, not the buyer — called claim_timeout, and the contract
> released the money. Ghosting doesn't work when silence itself settles."

**Fallback:** if the explorer is slow or down, stay on the viewer. The
hashes are listed there; say "every hash here links to the testnet
explorer" and continue. Do not narrate a loading page.

### 1:45–2:05 — Proof: dispute splits (arbiter, then arbiter disappears)

**Clicks:** back to the viewer tab, point at
`dispute-split-75-25 — escrow #2, 4 XLM`. Click the `resolve:` link, or
switch to its pre-loaded tab.

> "Escrow two covers the unhappy path: four XLM, the buyer disputed, and
> the arbiter split it seventy-five twenty-five. Note the buyer already
> held the plaintext when disputing — a dispute contests payment, it
> can't un-deliver content, and the reason hash on-chain is a commitment
> to a reason, not evidence; the arbiter judges from the bundle and
> terms shared off-chain. The arbiter is a named, trusted party the
> buyer explicitly consented to at funding — but only for a disputed
> escrow. It can't touch undisputed funds, there's no admin key over
> those, and a distinct address alone doesn't prove independence. And
> escrow three
> shows the liveness fallback live: two XLM, the buyer disputed, the
> arbiter never resolved, the twenty-five-second dispute window lapsed,
> and an unrelated keeper called claim_timeout for a fifty-fifty split.
> A missing arbiter can't lock funds forever."

### 2:05–2:30 — Trust model and honest limits

**Clicks:** scroll back up to the **How it works** list, or stay on the
proof section. Either is fine; don't hunt for a page.

> "What do you have to trust? The contract code, the arbiter only when
> there's a dispute — with a fifty-fifty fallback if they vanish, as
> escrow three just showed — and your own keys, including keeping the
> commitment salt secret until reveal. The CLI's verify and accept read
> the escrow straight from chain by ID, so the buyer checks the
> on-chain commitment, not a hand-copied hash. Bundle contents never touch the
> chain — only hashes do — though metadata, parties, amount, and timing
> is public. Straight about limits: unaudited, testnet-only,
> demonstrated with XLM, and the contract can't judge quality or verify
> the bundle for you. That's the buyer's verification, the review
> window, and the arbiter."

### 2:30–2:45 — Closing

**On screen:** viewer top, or the repo README if you prefer ending on code.

> "Per-request payments let agents pay. SealedMilestone covers the other
> half: negotiated, confidential work where showing the deliverable is
> the risk. Commit the hash, fund the escrow, reveal a sealed bundle —
> and let silence settle. The repo, the contract, and every transaction
> are linked below. Thanks for watching."

## If the internet dies entirely

The demo still works offline except for the explorer clicks:

1. Serve the repo locally: from the repo root run
   `python3 -m http.server 8000`, then open `http://localhost:8000/web/`.
   (Opening `web/index.html` as a `file://` page won't work — the proof
   section fetches `../proof.json`, which needs HTTP.)
2. The salted commitment calculator and the full proof list render the
   same (the calculator generates its salt locally; no network needed).
3. Replace the explorer clicks with `proof.json` open in an editor, and
   say the hashes are verifiable on the testnet explorer. For a recorded
   video, re-record just those two clicks later if you can; for a live
   demo, this is enough.

## Optional: live re-run on testnet

Only if a judge asks to see it run live, or for a second take. From the
repo root, with Node 22+ and dependencies installed (`npm install`):

```sh
cp proof.json proof.backup.json   # see warning below
CONTRACT_ID=CBA4GXY2EEGP4FYBNVI7YXLZRONUPRHEKAZA2KYERXYLUBYJW5ZH5JUY node src/demo.mjs
```

What happens: four fresh accounts are created and funded via Friendbot,
then the same four scenarios run against the same contract — 5 XLM
happy path, 3 XLM ghosting, 4 XLM dispute split 75/25, 2 XLM
arbiter-disappears timeout split (includes two real 32-second waits).
That's 18 transactions plus the waits, so budget roughly **2–4 minutes** depending
on testnet and Friendbot speed; it can take longer, and Friendbot
rate-limiting is the usual reason. Console lines to narrate over:
`funded …`, `happy path done …`, `waiting out 25s review window…`,
`ghosting done …`, `dispute done …`, `arbiter-timeout done …`,
`proof.json written`.

> **Warning — `proof.json` gets overwritten.** The demo writes a new
> `proof.json` when it finishes. The commitment stays the same (same
> sample report), but the parties, bundle hashes, transaction hashes, and
> escrow IDs all change — IDs keep counting up on the same contract, so
> the new escrows won't be #0/#1/#2/#3. That's why the `cp` backup comes
> first: restore it afterwards with `mv proof.backup.json proof.json`
> if you want the repo and viewer to keep showing the original run.
> Don't commit or push the overwritten file unless you mean to replace
> the published proof everywhere, including this script's numbers.
