// End-to-end testnet demo: four escrows, four endings, v3 bundles
// (salted commitments, fresh salt per escrow; buyer funds only with
// explicit expected-arbiter consent).
//   1. happy path        — fund, reveal v2 bundle, buyer verifies, accept
//   2. buyer ghosts      — fund, reveal, review window lapses, keeper releases
//   3. dispute           — fund, reveal, dispute, arbiter splits 75/25
//   4. arbiter disappears— fund, reveal, dispute, dispute window lapses,
//                          third party claim_timeout splits 50/50
// Commitment salt is picked BEFORE create (commitment on-chain), the
// bundle is sealed AFTER create (escrowId known) with full context
// {escrowId, seller, buyer, commitment, termsHash} and the salt inside
// the encrypted payload; buyer verifies bundle vs the on-chain escrow
// (commitment/context/anchored bundle_hash) before accept/dispute.
// Requires CONTRACT_ID env. Writes proof.json (public data only).
import { readFileSync, writeFileSync } from "node:fs";
import { SealedMilestoneClient, TESTNET, friendbot, Keypair } from "./client.mjs";
import { generateSealKeypair, seal, open, sha256hex, verifyBundleHash, createCommitment } from "./seal.mjs";
import { assertBundleMatchesEscrow } from "./verify.mjs";

const contractId = process.env.CONTRACT_ID;
if (!contractId) throw new Error("set CONTRACT_ID");
const client = new SealedMilestoneClient(contractId);
const now = () => Math.floor(Date.now() / 1000);
const XLM = 10_000_000n;
const STATUSES = ["Proposed","Funded","Revealed","Disputed","Released","Refunded","Split","Cancelled"];
const proof = {
  contractId, network: "testnet",
  version: "v3 salted commitments + buyer arbiter consent + chain-bound verify",
  scenarios: [],
};

const seller = Keypair.random();
const buyer = Keypair.random();
const arbiter = Keypair.random();
const keeper = Keypair.random(); // unrelated third party for permissionless timeouts
for (const kp of [seller, buyer, arbiter, keeper]) await friendbot(kp.publicKey());
proof.parties = {
  seller: seller.publicKey(), buyer: buyer.publicKey(),
  arbiter: arbiter.publicKey(), keeper: keeper.publicKey(),
};
console.log("funded", proof.parties);

const report = readFileSync(new URL("../examples/sample-report.md", import.meta.url));
const terms = readFileSync(new URL("../examples/terms.md", import.meta.url));
// Plaintext hash of the sample, for reference only — it is NOT the
// commitment anymore (salted per escrow, see scenarios[].commitment).
proof.sampleReportSha256 = sha256hex(report);
const termsHash = sha256hex(terms);
const buyerSeal = generateSealKeypair();
proof.termsHash = termsHash;

async function newEscrow(amountXlm, reviewWindow, disputeWindow = 14 * 86400) {
  // Fresh salt per escrow: same report, unlinkable commitments.
  const { commitment, salt } = createCommitment(report);
  const r = await client.create(seller, {
    buyer: buyer.publicKey(), arbiter: arbiter.publicKey(),
    token: TESTNET.xlmSac, amount: BigInt(amountXlm) * XLM,
    deliverableHash: commitment, termsHash,
    fundDeadline: now() + 3600, revealDeadline: now() + 7200,
    reviewWindow, disputeWindow,
  });
  const id = Number(r.value);
  // Seal after create so the v2 context can bind the real escrowId.
  const context = {
    escrowId: String(id), seller: seller.publicKey(), buyer: buyer.publicKey(),
    commitment, termsHash,
  };
  const bundle = seal(report, buyerSeal.publicKey, context,
    { commitmentSalt: salt });
  if (bundle.v !== 3 || !verifyBundleHash(bundle)) throw new Error("v3 bundle seal failed");
  return { id, createTx: r.hash, bundle, context, commitment };
}

// Chain-bound: read the escrow back and compare commitment/context/
// anchored bundle_hash before decrypting. Self-reported by this demo
// script — not an independent attestation.
async function buyerVerify(id, bundle, context) {
  const escrow = await client.get(buyer.publicKey(), id);
  assertBundleMatchesEscrow(bundle, escrow, id);
  const opened = open(bundle, buyerSeal.privateKey, context.commitment, context);
  if (!opened.equals(report)) throw new Error("bundle plaintext mismatch");
  return true;
}

async function finalStatus(id) {
  const state = await client.get(buyer.publicKey(), id);
  return STATUSES[state.status] ?? state.status;
}

// 1. Happy path — buyer verifies before accept
{
  const { id, createTx, bundle, context, commitment } = await newEscrow(5, 3600);
  const fund = await client.fund(buyer, id, arbiter.publicKey());
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  await buyerVerify(id, bundle, context);
  const accept = await client.accept(buyer, id);
  proof.scenarios.push({
    name: "happy-path", escrowId: id, amountXlm: 5, bundleVersion: 3, commitment,
    bundleHash: bundle.bundleHash, buyerVerification: "demo script verified bundle vs on-chain escrow before accept (self-reported, not independently attested)",
    txs: { create: createTx, fund: fund.hash, reveal: reveal.hash, accept: accept.hash },
    finalStatus: await finalStatus(id),
  });
  console.log("happy path done", id, accept.hash);
}

// 2. Buyer ghosting -> permissionless timeout release (25s review window)
{
  const { id, createTx, bundle, commitment } = await newEscrow(3, 25);
  const fund = await client.fund(buyer, id, arbiter.publicKey());
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  console.log("waiting out 25s review window…");
  await new Promise((r) => setTimeout(r, 32_000));
  const timeout = await client.claimTimeout(keeper, id); // anyone may call
  proof.scenarios.push({
    name: "buyer-ghosting-auto-release", escrowId: id, amountXlm: 3, bundleVersion: 3, commitment,
    bundleHash: bundle.bundleHash,
    txs: { create: createTx, fund: fund.hash, reveal: reveal.hash, claimTimeout: timeout.hash },
    finalStatus: await finalStatus(id),
  });
  console.log("ghosting done", id, timeout.hash);
}

// 3. Dispute -> arbiter split 75/25
{
  const { id, createTx, bundle, context, commitment } = await newEscrow(4, 3600);
  const fund = await client.fund(buyer, id, arbiter.publicKey());
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  await buyerVerify(id, bundle, context);
  const reasonHash = sha256hex(Buffer.from("PoC does not reproduce on current build"));
  const dispute = await client.dispute(buyer, id, reasonHash);
  const resolve = await client.resolve(arbiter, id, 7500);
  proof.scenarios.push({
    name: "dispute-split-75-25", escrowId: id, amountXlm: 4, bundleVersion: 3, commitment,
    bundleHash: bundle.bundleHash, reasonHash,
    txs: {
      create: createTx, fund: fund.hash, reveal: reveal.hash,
      dispute: dispute.hash, resolve: resolve.hash,
    },
    finalStatus: await finalStatus(id),
  });
  console.log("dispute done", id, resolve.hash);
}

// 4. Arbiter disappears -> dispute window (25s) lapses -> 50/50 fallback
{
  const { id, createTx, bundle, context, commitment } = await newEscrow(2, 3600, 25);
  const fund = await client.fund(buyer, id, arbiter.publicKey());
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  await buyerVerify(id, bundle, context);
  const reasonHash = sha256hex(Buffer.from("Deliverable incomplete; arbiter unreachable in demo"));
  const dispute = await client.dispute(buyer, id, reasonHash);
  console.log("waiting out 25s dispute window (arbiter silent)…");
  await new Promise((r) => setTimeout(r, 32_000));
  const timeout = await client.claimTimeout(keeper, id); // third party, not a beneficiary
  proof.scenarios.push({
    name: "arbiter-disappears-timeout-split-50-50", escrowId: id, amountXlm: 2,
    bundleVersion: 3, commitment, bundleHash: bundle.bundleHash, reasonHash, disputeWindowSeconds: 25,
    txs: {
      create: createTx, fund: fund.hash, reveal: reveal.hash,
      dispute: dispute.hash, claimTimeout: timeout.hash,
    },
    finalStatus: await finalStatus(id),
  });
  console.log("arbiter-timeout done", id, timeout.hash);
}

proof.bundleHashes = proof.scenarios.map((s) => s.bundleHash);
proof.txCount = proof.scenarios.reduce((n, s) => n + Object.keys(s.txs).length, 0);
writeFileSync(new URL("../proof.json", import.meta.url), JSON.stringify(proof, null, 2) + "\n");
console.log("proof.json written", proof.txCount, "scenario txs");
