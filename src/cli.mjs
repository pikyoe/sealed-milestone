#!/usr/bin/env node
// SealedMilestone CLI. Secrets come from env vars, never from arguments.
//   CONTRACT_ID=C... SELLER_SECRET=... node src/cli.mjs create --buyer G... ...
//
// Buyer flow that matters: `verify` (or `open`) the bundle against the
// on-chain commitment BEFORE `accept`. The contract cannot check that a
// revealed bundle decrypts to the committed deliverable — only the buyer
// can. `accept --bundle ... --commitment ...` enforces that order.
import { readFileSync, writeFileSync } from "node:fs";
import { SealedMilestoneClient, TESTNET, Keypair } from "./client.mjs";
import {
  generateSealKeypair, seal, open, sha256hex, verifyBundleHash,
  createCommitment,
} from "./seal.mjs";
import { assertBundleMatchesEscrow, describeEscrow } from "./verify.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : dflt;
};
const client = () => {
  if (!process.env.CONTRACT_ID) throw new Error("set CONTRACT_ID");
  return new SealedMilestoneClient(process.env.CONTRACT_ID);
};
const kp = (env) => {
  if (!process.env[env]) throw new Error(`set ${env}`);
  return Keypair.fromSecret(process.env[env]);
};
const now = () => Math.floor(Date.now() / 1000);

// Public context from flags for `seal`. For a real escrow pass all of:
//   --escrow-id N --seller G... --buyer G... --terms-hash <hex>
//   --commitment <on-chain salted commitment>
// with COMMITMENT_SALT in env (from `commit`). Verify/accept do NOT use
// these flags anymore: they read the escrow from the chain via --id, so
// a hand-typed commitment can no longer bless a garbage bundle.
const contextFromFlags = () => {
  const ctx = {
    escrowId: flag("escrow-id"),
    seller: flag("seller"),
    buyer: flag("buyer"),
    commitment: flag("commitment"),
    termsHash: flag("terms-hash"),
  };
  return Object.values(ctx).some((v) => v !== undefined) ? ctx : null;
};

const loadBundle = () => {
  const bundle = JSON.parse(readFileSync(flag("bundle"), "utf8"));
  if (!verifyBundleHash(bundle)) {
    throw new Error(
      "bundleHash mismatch: this bundle file does not hash to its stated "
      + "bundleHash — it was modified after sealing. Do not accept.",
    );
  }
  return bundle;
};

// Chain-bound verification: read the escrow from the chain (--id),
// compare bundle commitment/context/bundle_hash against it, then
// decrypt and check the salted commitment. Throws (=> exit 1) on any
// failure. Source account for the read simulation: --source, else the
// buyer secret's public key.
const verifyBundle = async () => {
  const bundle = loadBundle();
  const id = flag("id");
  if (id === undefined) {
    throw new Error(
      "pass --id <escrow id>: verification reads the escrow from the "
      + "chain; a hand-typed --commitment proves nothing");
  }
  if (!process.env.BUYER_SEAL_PRIVATE_KEY) {
    throw new Error("set BUYER_SEAL_PRIVATE_KEY");
  }
  const source = flag("source")
    ?? (process.env.BUYER_SECRET ? kp("BUYER_SECRET").publicKey() : null);
  if (!source) throw new Error("pass --source G... (any funded account) or set BUYER_SECRET");
  const escrow = await client().get(source, id);
  const context = assertBundleMatchesEscrow(bundle, escrow, id);
  const pt = open(bundle, process.env.BUYER_SEAL_PRIVATE_KEY,
    context.commitment, context);
  return { bundle, pt, escrow, context };
};

const commands = {
  "seal-keygen"() {
    console.log(JSON.stringify(generateSealKeypair(), null, 2));
  },
  // Seller step 1, before create: fresh salt + salted commitment.
  // Prints the commitment (public, goes on-chain) and writes the salt
  // to a seller-private file. Keep the salt secret until reveal.
  commit() {
    const plaintext = readFileSync(flag("file"));
    const { commitment, salt } = createCommitment(plaintext);
    const out = flag("out", "commitment.json");
    writeFileSync(out, JSON.stringify({ commitment, salt }, null, 2),
      { mode: 0o600 });
    console.log(
      `commitment ${commitment}\n`
      + `salt written to ${out} (mode 600) — keep secret until reveal; `
      + `seal with COMMITMENT_SALT from that file`,
    );
  },
  seal() {
    const plaintext = readFileSync(flag("file"));
    const bundle = seal(plaintext, flag("buyer-seal-pubkey"), contextFromFlags(),
      { commitmentSalt: process.env.COMMITMENT_SALT });
    writeFileSync(flag("out", "bundle.json"), JSON.stringify(bundle, null, 2));
    console.log(
      `bundle v${bundle.v}\ncommitment ${bundle.commitment}\n`
      + `bundleHash ${bundle.bundleHash}`,
    );
  },
  // Buyer verify-before-accept: decrypts and checks commitment + context,
  // writes nothing. Exit 0 = safe to accept; exit 1 = dispute, don't accept.
  async verify() {
    const { bundle, pt, context } = await verifyBundle();
    console.log(
      `VERIFIED bundle v${bundle.v} against chain escrow #${flag("id")}: `
      + `plaintext (${pt.length} bytes) matches the salted commitment; `
      + `bundleHash ${bundle.bundleHash} equals the anchored bundle_hash; `
      + `context ${JSON.stringify(context)}`,
    );
  },
  async open() {
    const { pt } = await verifyBundle();
    writeFileSync(flag("out", "deliverable.out"), pt);
    console.log(`verified against commitment, wrote ${pt.length} bytes`);
  },
  async create() {
    const terms = readFileSync(flag("terms"));
    const r = await client().create(kp("SELLER_SECRET"), {
      buyer: flag("buyer"), arbiter: flag("arbiter"),
      token: flag("token", TESTNET.xlmSac),
      amount: flag("amount"), // base units (stroops for XLM)
      deliverableHash: flag("commitment"),
      termsHash: sha256hex(terms),
      fundDeadline: now() + Number(flag("fund-in", 3600)),
      revealDeadline: now() + Number(flag("reveal-in", 86400)),
      reviewWindow: Number(flag("review-window", 86400)),
      // Arbiter liveness fallback: if a dispute is unresolved after this
      // many seconds, anyone may claim_timeout for a 50/50 split.
      disputeWindow: Number(flag("dispute-window", 14 * 86400)),
    });
    console.log(`escrow id ${r.value} tx ${r.hash}`);
  },
  // Buyer consent: show the escrow (arbiter + windows first), require
  // --expected-arbiter naming the arbiter the buyer accepts. The
  // contract enforces the match; this CLI refuses to even send a fund
  // the buyer has not explicitly consented to.
  async fund() {
    const buyer = kp("BUYER_SECRET");
    const id = flag("id");
    const escrow = await client().get(buyer.publicKey(), id);
    console.log(describeEscrow(escrow, id));
    const expected = flag("expected-arbiter");
    if (!expected) {
      throw new Error(
        "pass --expected-arbiter G... naming the arbiter you accept "
        + `(escrow names ${escrow.arbiter}); funding is your consent`);
    }
    if (expected !== escrow.arbiter) {
      throw new Error(
        `arbiter mismatch: you expected ${expected}, escrow names `
        + `${escrow.arbiter}. Not funding.`);
    }
    console.log(await client().fund(buyer, id, expected));
  },
  async reveal() {
    const bundle = loadBundle();
    const seller = kp("SELLER_SECRET");
    const id = flag("id");
    // Refuse to anchor a bundle that does not match this escrow's
    // commitment/parties/terms — catching seller-side mistakes before
    // they become an on-chain dispute.
    const escrow = await client().get(seller.publicKey(), id);
    assertBundleMatchesEscrow(bundle, escrow, id, { requireAnchored: false });
    console.log(await client().reveal(seller, id, bundle.bundleHash));
  },
  async accept() {
    // With --bundle, verification runs first and a failure aborts before
    // any transaction is sent. Without it, accept is unguarded (legacy).
    if (flag("bundle")) {
      const { pt } = await verifyBundle();
      console.log(`verified bundle (${pt.length} bytes) before accept`);
    } else {
      console.error(
        "WARNING: accepting without --bundle chain verification. The "
        + "contract cannot check the deliverable; only you can.",
      );
    }
    console.log(await client().accept(kp("BUYER_SECRET"), flag("id")));
  },
  async dispute() {
    const reason = readFileSync(flag("reason"));
    console.log(await client().dispute(kp("BUYER_SECRET"), flag("id"), sha256hex(reason)));
  },
  async resolve() {
    console.log(await client().resolve(kp("ARBITER_SECRET"), flag("id"), Number(flag("seller-bps"))));
  },
  // Anyone may execute; funds always go to the party the deadline favors
  // (buyer on no-reveal, seller on buyer silence, 50/50 split if the
  // arbiter never resolves a dispute), never to the caller.
  async timeout() { console.log(await client().claimTimeout(kp("KEEPER_SECRET"), flag("id"))); },
  async status() {
    const e = await client().get(flag("source"), flag("id"));
    console.log(JSON.stringify(e, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  },
};

if (!commands[cmd]) {
  console.log(`usage: cli.mjs <${Object.keys(commands).join("|")}> [flags]`);
  process.exit(2);
}
Promise.resolve()
  .then(() => commands[cmd]())
  .catch((e) => { console.error(e.message); process.exit(1); });
