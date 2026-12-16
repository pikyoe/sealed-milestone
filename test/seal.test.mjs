import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSealKeypair, seal, open, sha256hex } from "../src/seal.mjs";

test("sealed bundle round-trips and commitment verifies", () => {
  const buyer = generateSealKeypair();
  const report = Buffer.from("# Critical: auth bypass in /admin\nPoC attached.");
  const bundle = seal(report, buyer.publicKey);
  assert.equal(bundle.commitment, sha256hex(report));
  assert.ok(!bundle.ciphertext.includes("Critical"));
  const opened = open(bundle, buyer.privateKey, bundle.commitment);
  assert.deepEqual(opened, report);
});

test("wrong buyer key cannot open the bundle", () => {
  const buyer = generateSealKeypair();
  const attacker = generateSealKeypair();
  const bundle = seal(Buffer.from("secret"), buyer.publicKey);
  assert.throws(() => open(bundle, attacker.privateKey));
});

test("tampered ciphertext fails authentication", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("secret report"), buyer.publicKey);
  const raw = Buffer.from(bundle.ciphertext, "base64");
  raw[0] ^= 0xff;
  bundle.ciphertext = raw.toString("base64");
  assert.throws(() => open(bundle, buyer.privateKey));
});

test("seller cannot swap deliverable after commitment", () => {
  const buyer = generateSealKeypair();
  const committed = sha256hex(Buffer.from("real report"));
  const swapped = seal(Buffer.from("empty report"), buyer.publicKey);
  assert.throws(() => open(swapped, buyer.privateKey, committed), /commitment mismatch/);
});

test("each seal uses fresh ephemeral key and IV", () => {
  const buyer = generateSealKeypair();
  const a = seal(Buffer.from("same"), buyer.publicKey);
  const b = seal(Buffer.from("same"), buyer.publicKey);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.notEqual(a.ephemeralPublicKey, b.ephemeralPublicKey);
  assert.equal(a.commitment, b.commitment);
});
