import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateSealKeypair, seal, createCommitment, sha256hex }
  from "../src/seal.mjs";
import { assertBundleMatchesEscrow, contextFromEscrow, describeEscrow }
  from "../src/verify.mjs";

const CLI = new URL("../src/cli.mjs", import.meta.url).pathname;
const run = (args, env = {}) => execFileSync("node", [CLI, ...args],
  { encoding: "utf8", env: { ...process.env, ...env } });

// --- chain-bound verification (pure, fake escrow as RPC would return) ---
function fixture() {
  const buyer = generateSealKeypair();
  const report = Buffer.from("real report");
  const termsHash = sha256hex(Buffer.from("terms"));
  const { commitment, salt } = createCommitment(report);
  const context = {
    escrowId: "0", seller: "GSELLER", buyer: "GBUYER", commitment, termsHash,
  };
  const bundle = seal(report, buyer.publicKey, context,
    { commitmentSalt: salt });
  const escrow = {
    seller: "GSELLER", buyer: "GBUYER", arbiter: "GARBITER",
    token: "CTOKEN", amount: 50_000_000n, status: 2,
    deliverable_hash: Buffer.from(commitment, "hex"),
    terms_hash: Buffer.from(termsHash, "hex"),
    bundle_hash: Buffer.from(bundle.bundleHash, "hex"),
    fund_deadline: 1n, reveal_deadline: 2n,
    review_window: 3600n, dispute_window: 1209600n,
  };
  return { buyer, report, bundle, escrow, context };
}

test("bundle matching the on-chain escrow passes", () => {
  const { bundle, escrow, context } = fixture();
  assert.deepEqual(assertBundleMatchesEscrow(bundle, escrow, 0), context);
  assert.deepEqual(contextFromEscrow(escrow, 0), context);
});

test("seller anchoring a different bundle_hash is caught", () => {
  const { bundle, escrow } = fixture();
  escrow.bundle_hash = Buffer.alloc(32, 7); // anchored something else
  assert.throws(() => assertBundleMatchesEscrow(bundle, escrow, 0),
    /bundle_hash mismatch vs chain/);
});

test("hand-typed commitment blessing garbage is caught vs chain", () => {
  const { buyer, escrow } = fixture();
  // Garbage bundle, internally consistent, wrong commitment.
  const garbage = seal(Buffer.from("lol"), buyer.publicKey, {
    escrowId: "0", seller: "GSELLER", buyer: "GBUYER",
    termsHash: Buffer.from(escrow.terms_hash).toString("hex"),
  });
  assert.throws(() => assertBundleMatchesEscrow(garbage, escrow, 0),
    /commitment mismatch vs chain/);
});

test("bundle sealed for another escrow/parties is caught vs chain", () => {
  const { buyer, report, escrow, context } = fixture();
  const salt = Buffer.alloc(32, 3);
  const { commitment } = createCommitment(report, salt);
  const other = seal(report, buyer.publicKey,
    { ...context, escrowId: "9", commitment },
    { commitmentSalt: salt });
  // Chain commitment/bundle_hash match the bundle; only context differs.
  escrow.deliverable_hash = Buffer.from(other.commitment, "hex");
  escrow.bundle_hash = Buffer.from(other.bundleHash, "hex");
  assert.throws(() => assertBundleMatchesEscrow(other, escrow, 0),
    /context mismatch vs chain/);
});

test("unrevealed escrow cannot be verified against", () => {
  const { bundle, escrow } = fixture();
  escrow.bundle_hash = Buffer.alloc(32, 0);
  assert.throws(() => assertBundleMatchesEscrow(bundle, escrow, 0),
    /no bundle_hash anchored/);
  // Reveal path (requireAnchored:false) accepts the matching bundle.
  assert.ok(assertBundleMatchesEscrow(bundle, escrow, 0,
    { requireAnchored: false }));
});

test("describeEscrow shows arbiter and windows before funding", () => {
  const { escrow } = fixture();
  const text = describeEscrow(escrow, 0);
  assert.match(text, /arbiter GARBITER/);
  assert.match(text, /reviewWindow 3600s {2}disputeWindow 1209600s/);
});

// --- CLI commit/seal flow (offline parts of the README commands) ---
test("cli commit writes a 600 salt file; seal reproduces commitment", () => {
  const dir = mkdtempSync(join(tmpdir(), "sealed-cli-"));
  const report = join(dir, "report.md");
  writeFileSync(report, "deliverable body\n");
  const commitOut = join(dir, "commitment.json");
  const out = run(["commit", "--file", report, "--out", commitOut]);
  const { commitment, salt } = JSON.parse(readFileSync(commitOut, "utf8"));
  assert.match(out, new RegExp(`commitment ${commitment}`));
  assert.equal(statSync(commitOut).mode & 0o777, 0o600);
  assert.notEqual(commitment, sha256hex(readFileSync(report)));

  const buyer = JSON.parse(run(["seal-keygen"]));
  const bundleOut = join(dir, "bundle.json");
  const sealOut = run(["seal", "--file", report,
    "--buyer-seal-pubkey", buyer.publicKey, "--out", bundleOut,
    "--escrow-id", "0", "--seller", "GSELLER", "--buyer", "GBUYER",
    "--commitment", commitment, "--terms-hash", "aa".repeat(32)],
    { COMMITMENT_SALT: salt });
  assert.match(sealOut, /bundle v3/);
  const bundle = JSON.parse(readFileSync(bundleOut, "utf8"));
  assert.equal(bundle.commitment, commitment);
  assert.ok(!JSON.stringify(bundle).includes(salt));
});

test("cli verify refuses without --id (no hand-typed commitment path)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sealed-cli-"));
  const bundleOut = join(dir, "bundle.json");
  const buyer = generateSealKeypair();
  writeFileSync(bundleOut, JSON.stringify(
    seal(Buffer.from("x"), buyer.publicKey)));
  assert.throws(
    () => run(["verify", "--bundle", bundleOut,
      "--commitment", "00".repeat(32)],
      { BUYER_SEAL_PRIVATE_KEY: buyer.privateKey, CONTRACT_ID: "CXXX" }),
    /pass --id/);
});
