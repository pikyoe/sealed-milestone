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
| Contract (testnet) | `CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6` |
| Deliverable used in all 4 scenarios | `examples/sample-report.md` (fictional security report) |
| Its SHA-256 commitment | `74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416` |
| Scenario 1 | escrow #0, 5 XLM, happy path → `Released` |
| Scenario 2 | escrow #1, 3 XLM, buyer ghosting → `Released` via `claim_timeout` |
| Scenario 3 | escrow #2, 4 XLM, dispute → arbiter split 75/25 → `Split` |
| Scenario 4 | escrow #3, 2 XLM, arbiter disappears → dispute timeout 50/50 → `Split` |

Final transaction of each scenario (the ones you click on camera):

- Happy path, `accept`: https://stellar.expert/explorer/testnet/tx/d88cd825752b3237bcf88821abecb3f8216e1fe9aa4759aa1c1c8466f78199af
- Ghosting, `claimTimeout`: https://stellar.expert/explorer/testnet/tx/d7e7cae5fc7616beee85640e24d1d1894aec577f80ba5d4513ff97af4a2ff279
- Dispute, `resolve`: https://stellar.expert/explorer/testnet/tx/8dd4e7274c81c62f2f416543dc34b6c05bf9a917d44b11c7a45feb32aca86a23
- Arbiter disappears, `claimTimeout`: https://stellar.expert/explorer/testnet/tx/31a668353218f1a7bd07c89aa6f4b416abd5bd4352c9315da37858033ae5646a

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
   textarea once, click **Compute commitment**, and check the output
   starts with `74fe0b01`. If it does not match, the copy lost or gained
   a trailing newline — re-copy from the raw file until it matches, then
   clear the textarea. Do not skip this check; segment 3 depends on it.
3. Pre-open the ghosting `claimTimeout` explorer link above in a third
   tab and let it load fully. Same for the dispute `resolve` link in a
   fourth tab. On camera you will switch to loaded tabs instead of
   waiting for the explorer — but still click the link in the viewer
   first if it loads fast (see segment 4).
4. Keep a terminal open in the repo root as a fallback, with this ready
   to run: `sha256sum examples/sample-report.md`.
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

> "The seller commits the SHA-256 hash of the deliverable on-chain —
> nothing is revealed. The buyer locks funds in a Soroban contract. Only
> then does the seller reveal, as an encrypted bundle that only the buyer
> can open. The buyer verifies it matches the original commitment before
> accepting — that check is theirs, because the contract can't see
> plaintext. Then accept, or dispute. And silence settles it: buyer
> ghosts, seller is paid; seller never reveals, buyer is refunded.
> Anyone can trigger those timeouts; the money goes to the party the
> deadline favors, never the caller."

### 0:50–1:15 — Commitment calculator

**Clicks:** click the textarea ("Paste report text…"), paste the
pre-copied `sample-report.md`, click **Compute commitment**. Let the
output line sit on screen: `commitment: 74fe0b01…`.

> "This is the commitment step, running locally in the browser — nothing
> is uploaded. I'm pasting the sample report we used in the testnet run,
> and this hash, starting 74fe0b01, is exactly the commitment recorded
> for all four escrows I'm about to show you. The buyer funded against
> this hash without ever seeing the report."

**Fallback:** if the hash does not start with `74fe0b01` (a paste
whitespace issue), don't debug on camera. Switch to the terminal, run
`sha256sum examples/sample-report.md`, and say: "Same hash from the file
directly." Then move on.

### 1:15–1:45 — Proof: happy path and buyer ghosting

**Clicks:** scroll to **Testnet proof**. Point at the contract ID, then
the first two headings: `happy-path — escrow #0, 5 XLM` and
`buyer-ghosting-auto-release — escrow #1, 3 XLM`. Click the
`claimTimeout:` link under escrow #1. If the explorer loads within a few
seconds, let it; otherwise switch to the pre-loaded tab from pre-flight.

> "This isn't a mockup — four escrows already ran end-to-end on Stellar
> testnet, against this contract. Escrow zero: five XLM, the buyer opened
> the bundle, verified it against the commitment, accepted, and the
> seller was paid. Escrow one is the interesting one: three XLM, the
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
> the arbiter split it seventy-five twenty-five. The arbiter is a named,
> trusted party — but only for a disputed escrow. It can't touch
> undisputed funds, there's no admin key over those. And escrow three
> shows the liveness fallback live: two XLM, the buyer disputed, the
> arbiter never resolved, the twenty-five-second dispute window lapsed,
> and an unrelated keeper called claim_timeout for a fifty-fifty split.
> A missing arbiter can't lock funds forever."

### 2:05–2:30 — Trust model and honest limits

**Clicks:** scroll back up to the **How it works** list, or stay on the
proof section. Either is fine; don't hunt for a page.

> "What do you have to trust? The contract code, the arbiter only when
> there's a dispute, and your own keys. Bundle contents never touch the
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
2. The commitment calculator and the full proof list render the same.
3. Replace the explorer clicks with `proof.json` open in an editor, and
   say the hashes are verifiable on the testnet explorer. For a recorded
   video, re-record just those two clicks later if you can; for a live
   demo, this is enough.

## Optional: live re-run on testnet

Only if a judge asks to see it run live, or for a second take. From the
repo root, with Node 22+ and dependencies installed (`npm install`):

```sh
cp proof.json proof.backup.json   # see warning below
CONTRACT_ID=CCWVFNQRAGXJYQDASZDHUXSTG3FOMYNLDHMV4S5TSJRYUDOT3FRG2HB6 node src/demo.mjs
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
