#!/usr/bin/env node
// SealedMilestone CLI. Secrets come from env vars, never from arguments.
//   CONTRACT_ID=C... SELLER_SECRET=S... node src/cli.mjs create --buyer G... ...
import { readFileSync, writeFileSync } from "node:fs";
import { SealedMilestoneClient, TESTNET, Keypair } from "./client.mjs";
import { generateSealKeypair, seal, open, sha256hex } from "./seal.mjs";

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

const commands = {
  "seal-keygen"() {
    console.log(JSON.stringify(generateSealKeypair(), null, 2));
  },
  seal() {
    const plaintext = readFileSync(flag("file"));
    const bundle = seal(plaintext, flag("buyer-seal-pubkey"));
    writeFileSync(flag("out", "bundle.json"), JSON.stringify(bundle, null, 2));
    console.log(`commitment ${bundle.commitment}\nbundleHash ${bundle.bundleHash}`);
  },
  open() {
    const bundle = JSON.parse(readFileSync(flag("bundle"), "utf8"));
    const pt = open(bundle, process.env.BUYER_SEAL_PRIVATE_KEY, flag("commitment"));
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
    });
    console.log(`escrow id ${r.value} tx ${r.hash}`);
  },
  async fund() { console.log(await client().fund(kp("BUYER_SECRET"), flag("id"))); },
  async reveal() {
    const bundle = JSON.parse(readFileSync(flag("bundle"), "utf8"));
    console.log(await client().reveal(kp("SELLER_SECRET"), flag("id"), bundle.bundleHash));
  },
  async accept() { console.log(await client().accept(kp("BUYER_SECRET"), flag("id"))); },
  async dispute() {
    const reason = readFileSync(flag("reason"));
    console.log(await client().dispute(kp("BUYER_SECRET"), flag("id"), sha256hex(reason)));
  },
  async resolve() {
    console.log(await client().resolve(kp("ARBITER_SECRET"), flag("id"), Number(flag("seller-bps"))));
  },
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
commands[cmd]().catch((e) => { console.error(e.message); process.exit(1); });
