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
} from "./seal.mjs";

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

// Public v2 context from flags. Any subset may be given; with none, seal
// produces a legacy v1 bundle. For a real escrow pass all of:
//   --escrow-id N --seller G... --buyer G... --terms-hash <hex>
// (commitment is derived from the plaintext / --commitment.)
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

// Decrypt + commitment + context check. Throws (=> exit 1) on any failure.
const verifyBundle = () => {
  const bundle = loadBundle();
  const commitment = flag("commitment");
  if (!commitment) {
    throw new Error(
      "pass --commitment <on-chain deliverable hash>: verifying against "
      + "the bundle's own claimed commitment proves nothing",
    );
  }
  if (!process.env.BUYER_SEAL_PRIVATE_KEY) {
    throw new Error("set BUYER_SEAL_PRIVATE_KEY");
  }
  const pt = open(bundle, process.env.BUYER_SEAL_PRIVATE_KEY, commitment,
    contextFromFlags());
  return { bundle, pt };
};

const commands = {
  "seal-keygen"() {
    console.log(JSON.stringify(generateSealKeypair(), null, 2));
  },
  seal() {
    const plaintext = readFileSync(flag("file"));
    const bundle = seal(plaintext, flag("buyer-seal-pubkey"), contextFromFlags());
    writeFileSync(flag("out", "bundle.json"), JSON.stringify(bundle, null, 2));
    console.log(
      `bundle v${bundle.v}\ncommitment ${bundle.commitment}\n`
      + `bundleHash ${bundle.bundleHash}`,
    );
  },
  // Buyer verify-before-accept: decrypts and checks commitment + context,
  // writes nothing. Exit 0 = safe to accept; exit 1 = dispute, don't accept.
  verify() {
    const { bundle, pt } = verifyBundle();
    console.log(
      `VERIFIED bundle v${bundle.v}: plaintext (${pt.length} bytes) hashes `
      + `to the commitment; bundleHash ${bundle.bundleHash} intact`
      + (bundle.context
        ? `; context ${JSON.stringify(bundle.context)}` : "; no context (v1)"),
    );
  },
  open() {
    const { pt } = verifyBundle();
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
  async fund() { console.log(await client().fund(kp("BUYER_SECRET"), flag("id"))); },
  async reveal() {
    const bundle = loadBundle();
    console.log(await client().reveal(kp("SELLER_SECRET"), flag("id"), bundle.bundleHash));
  },
  async accept() {
    // With --bundle, verification runs first and a failure aborts before
    // any transaction is sent. Without it, accept is unguarded (legacy).
    if (flag("bundle")) {
      const { pt } = verifyBundle();
      console.log(`verified bundle (${pt.length} bytes) before accept`);
    } else {
      console.error(
        "WARNING: accepting without --bundle verification. The contract "
        + "cannot check the deliverable; only you can, before accept.",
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
