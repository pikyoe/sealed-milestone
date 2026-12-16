// End-to-end testnet demo: three escrows, three endings.
//   1. happy path   — fund, reveal, buyer opens bundle, accept
//   2. buyer ghosts — fund, reveal, review window lapses, keeper releases
//   3. dispute      — fund, reveal, dispute, arbiter splits 75/25
// Requires CONTRACT_ID env. Writes proof.json (public data only).
import { readFileSync, writeFileSync } from "node:fs";
import { SealedMilestoneClient, TESTNET, friendbot, Keypair } from "./client.mjs";
import { generateSealKeypair, seal, open, sha256hex } from "./seal.mjs";

const contractId = process.env.CONTRACT_ID;
if (!contractId) throw new Error("set CONTRACT_ID");
const client = new SealedMilestoneClient(contractId);
const now = () => Math.floor(Date.now() / 1000);
const XLM = 10_000_000n;
const proof = { contractId, network: "testnet", scenarios: [] };

const seller = Keypair.random();
const buyer = Keypair.random();
const arbiter = Keypair.random();
for (const kp of [seller, buyer, arbiter]) await friendbot(kp.publicKey());
proof.parties = {
  seller: seller.publicKey(), buyer: buyer.publicKey(), arbiter: arbiter.publicKey(),
};
console.log("funded", proof.parties);

const report = readFileSync(new URL("../examples/sample-report.md", import.meta.url));
const terms = readFileSync(new URL("../examples/terms.md", import.meta.url));
const buyerSeal = generateSealKeypair();
const bundle = seal(report, buyerSeal.publicKey);

async function newEscrow(amountXlm, reviewWindow) {
  const r = await client.create(seller, {
    buyer: buyer.publicKey(), arbiter: arbiter.publicKey(),
    token: TESTNET.xlmSac, amount: BigInt(amountXlm) * XLM,
    deliverableHash: bundle.commitment, termsHash: sha256hex(terms),
    fundDeadline: now() + 3600, revealDeadline: now() + 7200, reviewWindow,
  });
  return { id: Number(r.value), createTx: r.hash };
}

// 1. Happy path
{
  const { id, createTx } = await newEscrow(5, 3600);
  const fund = await client.fund(buyer, id);
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  const opened = open(bundle, buyerSeal.privateKey, bundle.commitment);
  if (!opened.equals(report)) throw new Error("bundle mismatch");
  const accept = await client.accept(buyer, id);
  const state = await client.get(buyer.publicKey(), id);
  proof.scenarios.push({
    name: "happy-path", escrowId: id, amountXlm: 5,
    txs: { create: createTx, fund: fund.hash, reveal: reveal.hash, accept: accept.hash },
    finalStatus: ["Proposed","Funded","Revealed","Disputed","Released","Refunded","Split","Cancelled"][state.status] ?? state.status,
  });
  console.log("happy path done", id, accept.hash);
}

// 2. Buyer ghosting -> permissionless timeout release (25s review window)
{
  const { id, createTx } = await newEscrow(3, 25);
  const fund = await client.fund(buyer, id);
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  console.log("waiting out 25s review window…");
  await new Promise((r) => setTimeout(r, 32_000));
  const timeout = await client.claimTimeout(arbiter, id); // anyone may call
  const state = await client.get(buyer.publicKey(), id);
  proof.scenarios.push({
    name: "buyer-ghosting-auto-release", escrowId: id, amountXlm: 3,
    txs: { create: createTx, fund: fund.hash, reveal: reveal.hash, claimTimeout: timeout.hash },
    finalStatus: ["Proposed","Funded","Revealed","Disputed","Released","Refunded","Split","Cancelled"][state.status] ?? state.status,
  });
  console.log("ghosting done", id, timeout.hash);
}

// 3. Dispute -> arbiter split 75/25
{
  const { id, createTx } = await newEscrow(4, 3600);
  const fund = await client.fund(buyer, id);
  const reveal = await client.reveal(seller, id, bundle.bundleHash);
  const dispute = await client.dispute(
    buyer, id, sha256hex(Buffer.from("PoC does not reproduce on current build")),
  );
  const resolve = await client.resolve(arbiter, id, 7500);
  const state = await client.get(buyer.publicKey(), id);
  proof.scenarios.push({
    name: "dispute-split-75-25", escrowId: id, amountXlm: 4,
    txs: {
      create: createTx, fund: fund.hash, reveal: reveal.hash,
      dispute: dispute.hash, resolve: resolve.hash,
    },
    finalStatus: ["Proposed","Funded","Revealed","Disputed","Released","Refunded","Split","Cancelled"][state.status] ?? state.status,
  });
  console.log("dispute done", id, resolve.hash);
}

proof.commitment = bundle.commitment;
proof.bundleHash = bundle.bundleHash;
writeFileSync(new URL("../proof.json", import.meta.url), JSON.stringify(proof, null, 2));
console.log("proof.json written");
