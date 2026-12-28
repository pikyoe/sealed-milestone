import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSealKeypair, seal, open, sha256hex, createCommitment, commitmentOf } from "../src/seal.mjs";

test("sealed bundle round-trips and commitment verifies", () => {
  const buyer = generateSealKeypair();
  const report = Buffer.from("# Critical: auth bypass in /admin\nPoC attached.");
  const bundle = seal(report, buyer.publicKey);
  assert.equal(bundle.v, 3);
  // Salted: commitment is NOT the guessable unsalted plaintext hash,
  // and the salt itself never appears in the clear bundle JSON.
  assert.notEqual(bundle.commitment, sha256hex(report));
  assert.equal(bundle.commitment,
    commitmentOf(report, Buffer.from(bundle.commitmentSalt, "base64")));
  assert.ok(!JSON.stringify(bundle).includes(bundle.commitmentSalt));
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
  const committed = createCommitment(Buffer.from("real report")).commitment;
  const swapped = seal(Buffer.from("empty report"), buyer.publicKey);
  assert.throws(() => open(swapped, buyer.privateKey, committed), /commitment mismatch/);
});

test("each seal uses fresh ephemeral key, IV, and commitment salt", () => {
  const buyer = generateSealKeypair();
  const a = seal(Buffer.from("same"), buyer.publicKey);
  const b = seal(Buffer.from("same"), buyer.publicKey);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.notEqual(a.ephemeralPublicKey, b.ephemeralPublicKey);
  // Fresh salt per escrow: same deliverable, unlinkable commitments.
  assert.notEqual(a.commitment, b.commitment);
  // Same pre-committed salt reproduces the on-chain commitment.
  const c = createCommitment(Buffer.from("same"));
  const d = seal(Buffer.from("same"), buyer.publicKey, null,
    { commitmentSalt: c.salt });
  assert.equal(d.commitment, c.commitment);
});

test("salted commitment resists guessing a templated deliverable", () => {
  const report = Buffer.from("No findings. Severity: none.");
  const { commitment, salt } = createCommitment(report);
  assert.notEqual(commitment, sha256hex(report));
  assert.equal(commitmentOf(report, Buffer.from(salt, "base64")), commitment);
  assert.notEqual(
    commitmentOf(report, Buffer.alloc(32, 1)), commitment);
});

// ---- v2 context binding (docs/CRYPTO_SPEC.md) ----
import {
  encodeContext, verifyBundleHash, bundleHashOf,
} from "../src/seal.mjs";
import { createPrivateKey, createPublicKey } from "node:crypto";

const CTX = {
  escrowId: "7", seller: "GSELLER", buyer: "GBUYER", termsHash: "aa".repeat(32),
};

test("v3 context bundle round-trips with matching context", () => {
  const buyer = generateSealKeypair();
  const pt = Buffer.from("context-bound report");
  const bundle = seal(pt, buyer.publicKey, CTX);
  assert.equal(bundle.v, 3);
  assert.equal(bundle.context.commitment, bundle.commitment);
  assert.ok(verifyBundleHash(bundle));
  const opened = open(bundle, buyer.privateKey, bundle.commitment,
    { ...CTX, commitment: bundle.commitment });
  assert.deepEqual(opened, pt);
});

test("v1 bundle (no context) still opens — backward compatible", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("legacy"), buyer.publicKey, null,
    { legacyUnsalted: true });
  assert.equal(bundle.v, 1);
  assert.equal(bundle.commitment, sha256hex(Buffer.from("legacy")));
  assert.equal(bundle.context, undefined);
  assert.ok(verifyBundleHash(bundle));
  assert.deepEqual(open(bundle, buyer.privateKey, bundle.commitment),
    Buffer.from("legacy"));
});

test("replay into another escrow fails context check", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("report"), buyer.publicKey, CTX);
  assert.throws(
    () => open(bundle, buyer.privateKey, bundle.commitment,
      { ...CTX, escrowId: "8", commitment: bundle.commitment }),
    /context mismatch/,
  );
});

test("replay to different parties fails context check", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("report"), buyer.publicKey, CTX);
  for (const bad of [
    { ...CTX, seller: "GOTHER", commitment: bundle.commitment },
    { ...CTX, buyer: "GOTHER", commitment: bundle.commitment },
    { ...CTX, termsHash: "bb".repeat(32), commitment: bundle.commitment },
  ]) {
    assert.throws(() => open(bundle, buyer.privateKey, bundle.commitment, bad),
      /context mismatch/);
  }
});

test("tampered stored context fails authentication", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("report"), buyer.publicKey, CTX);
  bundle.context = { ...bundle.context, escrowId: "8" };
  // No expected context passed: the stored context feeds HKDF info + AAD,
  // so editing it must break decryption, not silently rebind the bundle.
  assert.throws(() => open(bundle, buyer.privateKey, bundle.commitment));
  assert.equal(verifyBundleHash(bundle), false);
});

test("tampered tag, salt, iv, and ephemeral key all fail", () => {
  const buyer = generateSealKeypair();
  const good = seal(Buffer.from("report"), buyer.publicKey, CTX);
  const flip = (b64) => {
    const raw = Buffer.from(b64, "base64"); raw[0] ^= 0xff;
    return raw.toString("base64");
  };
  for (const field of ["tag", "salt", "iv"]) {
    const bad = { ...good, [field]: flip(good[field]) };
    assert.throws(() => open(bad, buyer.privateKey, good.commitment), field);
  }
  const other = generateSealKeypair();
  const badKey = { ...good, ephemeralPublicKey: other.publicKey };
  assert.throws(() => open(badKey, buyer.privateKey, good.commitment));
});

test("garbage reveal is detectable: wrong plaintext, right format", () => {
  // Seller commits to the real report, then seals garbage. The bundle is
  // well-formed and decrypts — only the commitment check catches it.
  const buyer = generateSealKeypair();
  const committed = createCommitment(Buffer.from("real report")).commitment;
  const garbage = seal(Buffer.from("lol"), buyer.publicKey,
    { ...CTX, commitment: undefined });
  assert.throws(
    () => open(garbage, buyer.privateKey, committed,
      { ...CTX, commitment: garbage.commitment }),
    /commitment mismatch/,
  );
});

test("seal refuses a pre-committed context without its salt", () => {
  const buyer = generateSealKeypair();
  const { commitment, salt } = createCommitment(Buffer.from("report"));
  // No salt: a fresh salt would not reproduce the on-chain commitment.
  assert.throws(
    () => seal(Buffer.from("report"), buyer.publicKey,
      { ...CTX, commitment }),
    /needs the matching commitmentSalt/,
  );
  // Wrong salt: commitment mismatch.
  assert.throws(
    () => seal(Buffer.from("report"), buyer.publicKey,
      { ...CTX, commitment },
      { commitmentSalt: Buffer.alloc(32, 9).toString("base64") }),
    /does not match plaintext commitment/,
  );
  // Right salt: seals and opens against the pre-committed hash.
  const bundle = seal(Buffer.from("report"), buyer.publicKey,
    { ...CTX, commitment }, { commitmentSalt: salt });
  assert.equal(bundle.commitment, commitment);
  assert.deepEqual(
    open(bundle, buyer.privateKey, commitment, { ...CTX, commitment }),
    Buffer.from("report"));
});

test("context encoding is canonical and unambiguous", () => {
  const a = encodeContext({ buyer: "GB", seller: "GS" });
  const b = encodeContext({ seller: "GS", buyer: "GB" });
  assert.equal(a, b); // fixed field order, input order irrelevant
  assert.equal(a, "sealed-milestone-context-v2\nseller=2:GS\nbuyer=2:GB");
  // Length prefixes: values containing separators cannot alias another set.
  assert.notEqual(
    encodeContext({ seller: "x\nbuyer=2:GB" }),
    encodeContext({ seller: "x", buyer: "GB" }),
  );
  assert.equal(encodeContext(null), null);
  assert.equal(encodeContext({}), null);
});

test("bundleHash ignores JSON key order after round-trip", () => {
  const buyer = generateSealKeypair();
  const bundle = seal(Buffer.from("report"), buyer.publicKey, CTX);
  const shuffled = JSON.parse(JSON.stringify({
    bundleHash: bundle.bundleHash,
    context: {
      termsHash: bundle.context.termsHash,
      commitment: bundle.context.commitment,
      buyer: bundle.context.buyer,
      seller: bundle.context.seller,
      escrowId: bundle.context.escrowId,
    },
    commitment: bundle.commitment,
    ciphertext: bundle.ciphertext,
    tag: bundle.tag, iv: bundle.iv, salt: bundle.salt,
    ephemeralPublicKey: bundle.ephemeralPublicKey,
    alg: bundle.alg, v: bundle.v,
  }));
  assert.equal(bundleHashOf(shuffled), bundle.bundleHash);
  assert.ok(verifyBundleHash(shuffled));
});

// Known-answer vector from docs/CRYPTO_SPEC.md. Keys are throwaway test
// keys, published on purpose; never use them for a real escrow.
test("known-answer vector (v2, fixed keys/salt/iv)", () => {
  const buyerPublicKey = "MCowBQYDK2VuAyEA5bmYyzcY5N3iesCeMbnXQUxfDpAyekXxAVk8KjgU/H4=";
  const buyerPrivateKey = "MC4CAQAwBQYDK2VuBCIEIEBzWop/yA2pj01L0c/H8d1ZrjSjlXE7yNBXtf6fTnty";
  const ephemeralKeyPair = {
    privateKey: createPrivateKey({
      key: Buffer.from("MC4CAQAwBQYDK2VuBCIEIMhPXL5gvwzRvo5i0JgJoCkcwOsa/9Atjc9GY6FvU75x", "base64"),
      type: "pkcs8", format: "der",
    }),
    publicKey: createPublicKey({
      key: Buffer.from("MCowBQYDK2VuAyEAF0DzJex7wXcNfN6UQoJPICJ1IYqBo6ucY81Rj+1B3y0=", "base64"),
      type: "spki", format: "der",
    }),
  };
  const bundle = seal(
    Buffer.from("sealed-milestone test vector deliverable\n"),
    buyerPublicKey, CTX,
    { ephemeralKeyPair, salt: Buffer.from("0123456789abcdef"), iv: Buffer.from("0123456789ab"), legacyUnsalted: true },
  );
  assert.equal(bundle.commitment,
    "3d00960a80f5cf2d10ccd8f508e3d4ac68d970fa10fb3bde6d2b16048ec31ac6");
  assert.equal(bundle.ciphertext, "qsKXFvR+1kBupFgqVdxkvy3ubn++LX8CsNqN+knAUivaDoUNN8at1i4=");
  assert.equal(bundle.tag, "GGrMQD9mqBG21/vjz8cmbw==");
  assert.equal(bundle.bundleHash,
    "241384db8316c1706d6a7a858c4e5655255e432726bfd3fe11c31da36914fc38");
  assert.deepEqual(
    open(bundle, buyerPrivateKey, bundle.commitment,
      { ...CTX, commitment: bundle.commitment }),
    Buffer.from("sealed-milestone test vector deliverable\n"),
  );
});

// v3 salted known-answer vector: same throwaway keys, fixed commitment
// salt "fedcba9876543210" x2. Commitment must equal
// SHA-256(salt || plaintext), never SHA-256(plaintext).
test("known-answer vector (v3 salted, fixed keys/salts/iv)", () => {
  const buyerPublicKey = "MCowBQYDK2VuAyEA5bmYyzcY5N3iesCeMbnXQUxfDpAyekXxAVk8KjgU/H4=";
  const buyerPrivateKey = "MC4CAQAwBQYDK2VuBCIEIEBzWop/yA2pj01L0c/H8d1ZrjSjlXE7yNBXtf6fTnty";
  const ephemeralKeyPair = {
    privateKey: createPrivateKey({
      key: Buffer.from("MC4CAQAwBQYDK2VuBCIEIMhPXL5gvwzRvo5i0JgJoCkcwOsa/9Atjc9GY6FvU75x", "base64"),
      type: "pkcs8", format: "der",
    }),
    publicKey: createPublicKey({
      key: Buffer.from("MCowBQYDK2VuAyEAF0DzJex7wXcNfN6UQoJPICJ1IYqBo6ucY81Rj+1B3y0=", "base64"),
      type: "spki", format: "der",
    }),
  };
  const pt = Buffer.from("sealed-milestone test vector deliverable\n");
  const commitmentSalt = Buffer.from("fedcba9876543210fedcba9876543210");
  const { commitment } = createCommitment(pt, commitmentSalt);
  assert.equal(commitment,
    "360e067d8b420055d3d9faaad619542e94e40470a572f3d38098827bcfbaffec");
  assert.notEqual(commitment, sha256hex(pt));
  const bundle = seal(pt, buyerPublicKey, { ...CTX, commitment }, {
    ephemeralKeyPair,
    salt: Buffer.from("0123456789abcdef"), iv: Buffer.from("0123456789ab"),
    commitmentSalt,
  });
  assert.equal(bundle.v, 3);
  assert.equal(bundle.ciphertext,
    "MmMZcgzH2iweOLYflNc0hBm6DrZMXBIPrWp1eD81Wfcb7oCT+Kso472LmMhFDqFhu2+3W65qPkBGfQ7liSw8m4nFSvRQaXmjapRcfzI=");
  assert.equal(bundle.tag, "2wWXspkN2u+frhnov3n4Bw==");
  assert.equal(bundle.bundleHash,
    "1c336b30988ae4da32913cce0a4f2f6be8c2dd79a524c3993d3f74beeb87d89d");
  assert.deepEqual(
    open(bundle, buyerPrivateKey, commitment, { ...CTX, commitment }), pt);
});
