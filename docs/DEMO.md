# Demo script — SealedMilestone (2–3 minutes)

For a Stellar Hacks: Full Orbit judge video or live walkthrough. The
recorded version below needs no wallet and sends no transactions: it uses
the live proof viewer plus the three escrows already settled on testnet.
A live re-run is optional and described at the end.

**Total runtime:** about 2:45 at a normal speaking pace.
**One rule:** if a page is slow, keep talking and move on. Never wait on a
spinner on camera — the fallback for each segment says what to do instead.

## Deterministic data (use exactly these)

| Thing | Value |
|---|---|
| Live viewer | https://pikyoe.github.io/sealed-milestone/web/ |
| Repo | https://github.com/pikyoe/sealed-milestone |
| Contract (testnet) | `CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT` |
| Deliverable used in all 3 scenarios | `examples/sample-report.md` (fictional security report) |
| Its SHA-256 commitment | `74fe0b01b1d8d783b42809432985c99ec7a86f8edcf578ef0fba46deaa854416` |
| Scenario 1 | escrow #0, 5 XLM, happy path → `Released` |
| Scenario 2 | escrow #1, 3 XLM, buyer ghosting → `Released` via `claim_timeout` |
| Scenario 3 | escrow #2, 4 XLM, dispute → arbiter split 75/25 → `Split` |

Final transaction of each scenario (the ones you click on camera):

- Happy path, `accept`: https://stellar.expert/explorer/testnet/tx/31bc0b824e07b55f5cdb4f1479cb663395002bece9b8326046f91ac2be56a0b0
- Ghosting, `claimTimeout`: https://stellar.expert/explorer/testnet/tx/3d5145c44a97edf6a98c26996708132e518e35e63f117b4479b60571c8f045c5
- Dispute, `resolve`: https://stellar.expert/explorer/testnet/tx/103c6a318890462db09b1acc388ae587e9d022518776c52b2cc00137916636fd

Every other transaction hash is in `proof.json` in the repo root, and the
viewer renders all of them with explorer links.

## Pre-flight (5 minutes before recording)

1. Open https://pikyoe.github.io/sealed-milestone/web/ in a clean browser
   window, zoom so the text is readable at video resolution, scroll back
   to the top. Confirm the **Testnet proof** section at the bottom has
   loaded (you should see the contract ID and three scenario headings).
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
> can open, and opening it proves it matches the original commitment, so
> the work can't be swapped after funding. The buyer accepts, or
> disputes. And silence settles it: if the buyer ghosts past the review
> deadline, the seller is paid automatically. If the seller never
> reveals, the buyer is refunded."

### 0:50–1:15 — Commitment calculator

**Clicks:** click the textarea ("Paste report text…"), paste the
pre-copied `sample-report.md`, click **Compute commitment**. Let the
output line sit on screen: `commitment: 74fe0b01…`.

> "This is the commitment step, running locally in the browser — nothing
> is uploaded. I'm pasting the sample report we used in the testnet run,
> and this hash, starting 74fe0b01, is exactly the commitment recorded
> for all three escrows I'm about to show you. The buyer funded against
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

> "This isn't a mockup — three escrows already ran end-to-end on Stellar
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

### 1:45–2:05 — Proof: dispute split

**Clicks:** back to the viewer tab, point at
`dispute-split-75-25 — escrow #2, 4 XLM`. Click the `resolve:` link, or
switch to its pre-loaded tab.

> "Escrow two covers the unhappy path: four XLM, the buyer disputed with
> a reason hash recorded on-chain, and the arbiter split it seventy-five
> twenty-five. The arbiter's power is narrow by design — it can only
> split an escrow that's actually in dispute. It can't touch undisputed
> funds, and there's no admin key anywhere in the contract."

### 2:05–2:30 — Trust model and honest limits

**Clicks:** scroll back up to the **How it works** list, or stay on the
proof section. Either is fine; don't hunt for a page.

> "What do you have to trust? The contract code, the arbiter only when
> there's a dispute, and your own keys. The deliverable content never
> touches the chain — only hashes do — though the metadata, parties,
> amount, and timing, is public. And to be straight about the limits:
> this is unaudited and testnet-only, and the contract can't judge
> quality. That's what the review window and the arbiter are for."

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
CONTRACT_ID=CBI3DU7JNQI74T3IH5LAICLZCX4Z6FSSRSIA7QOY46G3VNBSHOLLYMZT node src/demo.mjs
```

What happens: three fresh accounts are created and funded via Friendbot,
then the same three scenarios run against the same contract — 5 XLM
happy path, 3 XLM ghosting (includes a real 32-second wait for the 25s
review window to lapse), 4 XLM dispute split 75/25. That's 13
transactions plus the wait, so budget roughly **1.5–3 minutes** depending
on testnet and Friendbot speed; it can take longer, and Friendbot
rate-limiting is the usual reason. Console lines to narrate over:
`funded …`, `happy path done …`, `waiting out 25s review window…`,
`ghosting done …`, `dispute done …`, `proof.json written`.

> **Warning — `proof.json` gets overwritten.** The demo writes a new
> `proof.json` when it finishes. The commitment stays the same (same
> sample report), but the parties, bundle hash, transaction hashes, and
> escrow IDs all change — IDs keep counting up on the same contract, so
> the new escrows won't be #0/#1/#2. That's why the `cp` backup comes
> first: restore it afterwards with `mv proof.backup.json proof.json`
> if you want the repo and viewer to keep showing the original run.
> Don't commit or push the overwritten file unless you mean to replace
> the published proof everywhere, including this script's numbers.
