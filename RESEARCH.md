# Riset Stellar Hacks: Full Orbit (17 Des 2026)

Deadline 29 Des 2026 20:00 UTC. Pool $10k XLM top-10. Scoring: working 30,
innovation 25, market fit 25, code quality 20. Tema bebas, "connect two
tracks from the mixtape" disarankan resmi.

## 2026 mixtape (resmi)
- x402 + MPP agent payments live mainnet; Stellar CLI agent commands.
- ZK: Noir/RISC Zero verifiers, Confidential Tokens, Private Payments preview.
- Smart-account delegated auth, passkeys, OpenZeppelin Contracts v0.8.
- RWA >$5B, Axelar/CCTP/LayerZero, new stablecoins.
Sumber: https://www.risein.com/programs/stellar-hacks-full-orbit
https://developers.stellar.org/docs/build/agentic-payments/x402
https://developers.stellar.org/docs/build/agentic-payments/mpp

## Pemenang / pola menang sebelumnya
- PayZoll (AI payroll), StellarFinance, Soroban-to-MCP + Policy Signers
  (Build Better). https://hidorahacks.medium.com/stellar-build-better-hackathon-winners-and-highlights-85a83f0f1002
- Olio: private USDC freelancer, juara Payments APAC.
- Sub Rosa: sealed bids/proposals Soroban+Drand, juara Istanbul, kini infra
  mainnet. https://github.com/karagozemin/Sub-Rosa
- Pacta: escrow medical tourism, juara scale Istanbul.
Pola: masalah nyata spesifik + demo jalan + teknologi khas Stellar, bukan
clone generik.

## Kompetitor langsung yang sudah ada (jangan duplikasi)
- Stellar Policy Pay: vault policy x402, entry Full Orbit berjalan.
  https://github.com/Stellar-Policy-Pay/frontend
- Pactwright: escrow pembelian agent x402 + verifier verdict.
  https://pactwright.github.io/docs/
- KirimLink: payment link freelancer Indonesia, entry Full Orbit.
- Scout/NafuSec/sdkt: scanner Soroban matang (29-34 detector).
- Receptum/Soroban Forge/Trustless Work: escrow generik.

## Perbandingan ide (estimasi)
| Ide | W30 | I25 | M25 | C20 | Total |
|---|---:|---:|---:|---:|---:|
| Sealed deliverable escrow (commit-reveal laporan/rahasia) | 26 | 22 | 23 | 17 | 88 |
| x402 invoice/usage billing | 27 | 17 | 21 | 17 | 82 |
| Escrow agent generik | 26 | 16 | 22 | 17 | 81 |
| Soroban security scanner | 24 | 15 | 18 | 18 | 75 |
| Payment link | 28 | 10 | 20 | 16 | 74 |
| Reputation attestation | 25 | 14 | 19 | 16 | 74 |
| Remittance ID | 20 | 11 | 21 | 14 | 66 |

## Pilihan: SealedMilestone
Escrow Soroban untuk deliverable rahasia (laporan keamanan, audit, riset,
dataset, kerja agent): seller commit hash + enkripsi ke buyer, buyer fund
USDC/XLM, seller reveal, buyer accept/dispute, auto-release saat buyer
ghosting, auto-refund saat seller tidak reveal, arbiter split. Receipt
reputasi sebagai output.
Diferensiasi: Pactwright = pembelian API agent + verifier; Sub Rosa =
sealed bidding/proposal kompetitif; SealedMilestone = penjualan deliverable
rahasia 1-ke-1 dengan ack deadline triage gaya bug bounty.
Pitch: "x402 membuat agent bisa membayar; SealedMilestone membuat researcher
dan agent berani menyerahkan pekerjaan bernilai sebelum pembayaran bisa
dicuri atau ditahan tanpa batas."
