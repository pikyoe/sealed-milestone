# Threat model

| Threat | Mitigation |
|---|---|
| Buyer copies deliverable, refuses to pay | Funds locked before reveal; silence auto-releases after review window |
| Seller takes funding, never delivers | Reveal deadline; permissionless refund to buyer |
| Seller swaps deliverable after funding | SHA-256 commitment recorded pre-funding; buyer verifies on open |
| Buyer disputes in bad faith | Arbiter split; reason hash on-chain; seller evidence = bundle + commitment |
| Arbiter abuses power | Can only split *disputed* escrows; cannot touch undisputed funds, no admin key |
| Bundle intercepted | X25519 ephemeral ECDH + AES-256-GCM; only buyer key opens |
| Replay / double settlement | Status machine; terminal states reject every transition (tested) |
| Funds stuck by archived state | Persistent TTL extended ~60 days on every write |
| Rounding theft in split | Integer bps math, remainder to buyer, conservation tested |

## Known limits (honest)
- The contract cannot verify plaintext quality; that is the buyer's review
  window and, on dispute, the arbiter's job.
- Bundle delivery transport (email, IPFS, agent message) is out of scope;
  only its hash is anchored.
- Metadata (parties, amount, timing) is public on-chain.
- Unaudited. Testnet only. Do not use with real funds.
