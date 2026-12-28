// Sealed bundle crypto: encrypt a deliverable to the buyer's X25519 key.
// Commitment (v3) = SHA-256(salt || plaintext bytes) with a fresh random
// 32-byte salt, recorded on-chain before funding. The salt is secret
// until reveal and travels ONLY inside the encrypted payload, so a short
// or templated deliverable cannot be guessed offline from the public
// commitment, and reusing the same deliverable across escrows does not
// link them (fresh salt per escrow). Legacy v1/v2 bundles used the
// unsalted SHA-256(plaintext) and still open for backward compatibility.
// Buyer decrypts after reveal and checks the plaintext hashes to the
// commitment. The contract never sees plaintext and cannot check that a
// revealed bundle decrypts to the commitment — that check is the buyer's,
// before accept (see docs/CRYPTO_SPEC.md and docs/THREAT_MODEL.md).
//
// Bundle v1 (no context) is unchanged for backward compatibility.
// Bundle v2 binds a public context {escrowId, seller, buyer, commitment,
// termsHash} into both the HKDF info string and the AES-GCM AAD, so a
// bundle sealed for one escrow/parties cannot be replayed into another.
// Context is metadata, not a secret, and is stored in the bundle.
// NOTE: plain ECDH gives no sender authentication — anyone who knows the
// buyer's public key can seal a bundle to it. Integrity of the deliverable
// comes from the pre-funding commitment check, not from who produced the
// ciphertext.
import {
  createHash, createCipheriv, createDecipheriv, diffieHellman,
  generateKeyPairSync, hkdfSync, randomBytes, createPublicKey, createPrivateKey,
} from "node:crypto";

export const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");

export const COMMITMENT_SALT_BYTES = 32;

/** Salted commitment hex for plaintext + salt (Buffer). */
export function commitmentOf(plaintext, salt) {
  return createHash("sha256").update(salt).update(plaintext).digest("hex");
}

/**
 * Seller step 1, BEFORE create: pick a fresh salt and compute the
 * commitment to record on-chain. Keep `salt` (base64) secret until
 * reveal — anyone holding it can test guesses against the commitment.
 * It is delivered to the buyer inside the sealed bundle at reveal.
 */
export function createCommitment(plaintext, salt = randomBytes(COMMITMENT_SALT_BYTES)) {
  if (!Buffer.isBuffer(salt) || salt.length !== COMMITMENT_SALT_BYTES) {
    throw new Error(`commitment salt must be ${COMMITMENT_SALT_BYTES} bytes`);
  }
  return { commitment: commitmentOf(plaintext, salt), salt: salt.toString("base64") };
}

const saltFrom = (v) => {
  if (v === undefined || v === null) return null;
  const buf = Buffer.isBuffer(v) ? v : Buffer.from(String(v), "base64");
  if (buf.length !== COMMITMENT_SALT_BYTES) {
    throw new Error(`commitment salt must be ${COMMITMENT_SALT_BYTES} bytes (base64)`);
  }
  return buf;
};

export function generateSealKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
  };
}

const CONTEXT_FIELDS = ["escrowId", "seller", "buyer", "commitment", "termsHash"];

/** Normalize a context object; returns null when no field is present. */
export function normalizeContext(context) {
  if (!context) return null;
  const out = {};
  for (const field of CONTEXT_FIELDS) {
    let v = context[field];
    if (v === undefined || v === null || v === "") continue;
    v = String(v).trim();
    if (field === "commitment" || field === "termsHash") v = v.toLowerCase();
    out[field] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Canonical context encoding (docs/CRYPTO_SPEC.md): fixed field order,
 * each present field as `key=<utf8-byte-length>:<value>`, LF-joined,
 * under a domain-separation header. Length prefixes make the encoding
 * unambiguous even if a value contains `=` or newlines.
 */
export function encodeContext(context, version = 2) {
  const ctx = normalizeContext(context);
  if (!ctx) return null;
  const lines = [`sealed-milestone-context-v${version}`];
  for (const field of CONTEXT_FIELDS) {
    if (ctx[field] === undefined) continue;
    lines.push(`${field}=${Buffer.byteLength(ctx[field], "utf8")}:${ctx[field]}`);
  }
  return lines.join("\n");
}

function deriveKey(shared, salt, context, version = 2) {
  const encoded = encodeContext(context, version);
  const info = encoded
    ? `sealed-milestone-v${version}\n${encoded}`
    : `sealed-milestone-v${version}`;
  return Buffer.from(hkdfSync("sha256", shared, salt, info, 32));
}

// v3 encrypted payload framing: magic + salt, then the plaintext.
// The salt never appears in the clear bundle JSON.
const V3_MAGIC = Buffer.from("SM3\0", "latin1");
const frameV3 = (commitmentSalt, plaintext) =>
  Buffer.concat([V3_MAGIC, commitmentSalt, plaintext]);
function unframeV3(payload) {
  const head = V3_MAGIC.length + COMMITMENT_SALT_BYTES;
  if (payload.length < head || !payload.subarray(0, V3_MAGIC.length).equals(V3_MAGIC)) {
    throw new Error("v3 bundle payload is malformed (missing commitment salt)");
  }
  return {
    commitmentSalt: payload.subarray(V3_MAGIC.length, head),
    plaintext: payload.subarray(head),
  };
}

const BUNDLE_FIELDS = [
  "v", "alg", "ephemeralPublicKey", "salt", "iv", "tag", "ciphertext",
  "commitment", "context",
];

/**
 * bundleHash = SHA-256 of the canonical JSON of the bundle without the
 * bundleHash field itself (fixed field order above; `context` omitted
 * for v1). This is the hash anchored on-chain at reveal.
 */
export function bundleHashOf(bundle) {
  const canonical = {};
  for (const field of BUNDLE_FIELDS) {
    if (bundle[field] === undefined) continue;
    // Context keys are re-emitted in fixed field order so the hash does
    // not depend on JSON key order after transport/storage round-trips.
    canonical[field] = field === "context"
      ? normalizeContext(bundle.context)
      : bundle[field];
  }
  return sha256hex(Buffer.from(JSON.stringify(canonical), "utf8"));
}

export function verifyBundleHash(bundle) {
  return typeof bundle?.bundleHash === "string"
    && bundle.bundleHash === bundleHashOf(bundle);
}

/**
 * Encrypt plaintext (Buffer) to buyer public key (base64 SPKI DER).
 * With a non-empty `context`, produces a v2 bundle bound to that context;
 * without one, produces a v1 bundle identical in format to earlier
 * versions. `options` ({ephemeralKeyPair, salt, iv}) exists only so tests
 * can pin a known-answer vector — production callers must not pass it,
 * because reused salt/IV/ephemeral keys weaken the bundle.
 */
export function seal(plaintext, buyerPublicKeyB64, context = null, options = {}) {
  const ctx = normalizeContext(context);
  // Default (v3): salted commitment. `legacyUnsalted` exists only to
  // reproduce v1/v2 bundles in tests/docs; production must not use it,
  // because an unsalted commitment of a guessable deliverable leaks it.
  const legacy = options.legacyUnsalted === true;
  let commitmentSalt = null;
  let commitment;
  if (legacy) {
    commitment = sha256hex(plaintext);
  } else {
    commitmentSalt = saltFrom(options.commitmentSalt) ?? randomBytes(COMMITMENT_SALT_BYTES);
    commitment = commitmentOf(plaintext, commitmentSalt);
    if (ctx?.commitment && ctx.commitment !== commitment && !options.commitmentSalt) {
      throw new Error(
        "context commitment was pre-committed on-chain, so sealing needs the "
        + "matching commitmentSalt (from createCommitment) — a fresh salt "
        + "would produce a different commitment",
      );
    }
  }
  if (ctx?.commitment && ctx.commitment !== commitment) {
    throw new Error(
      `context commitment ${ctx.commitment} does not match plaintext commitment ${commitment}`,
    );
  }
  if (ctx) ctx.commitment = commitment;
  const version = legacy ? (ctx ? 2 : 1) : 3;
  const eph = options.ephemeralKeyPair ?? generateKeyPairSync("x25519");
  const buyerPub = createPublicKey({
    key: Buffer.from(buyerPublicKeyB64, "base64"), type: "spki", format: "der",
  });
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: buyerPub });
  const salt = options.salt ?? randomBytes(16);
  const iv = options.iv ?? randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm", deriveKey(shared, salt, ctx, version), iv);
  const encoded = encodeContext(ctx, version);
  if (encoded) cipher.setAAD(Buffer.from(encoded, "utf8"));
  const payload = legacy ? plaintext : frameV3(commitmentSalt, plaintext);
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
  const bundle = {
    v: version,
    alg: "X25519+HKDF-SHA256+AES-256-GCM",
    ephemeralPublicKey: eph.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    commitment,
  };
  if (ctx) bundle.context = ctx;
  bundle.bundleHash = bundleHashOf(bundle);
  // Seller convenience, NOT part of the bundle: the salt used, so a
  // seal-first flow can record it. Never send this to the buyer early.
  if (!legacy) {
    Object.defineProperty(bundle, "commitmentSalt", {
      value: commitmentSalt.toString("base64"), enumerable: false,
    });
  }
  return bundle;
}

/**
 * Decrypt a bundle with the buyer private key and verify the plaintext
 * against `expectedCommitment` (the on-chain commitment — pass it
 * explicitly; defaulting to the bundle's own claim proves nothing).
 * For v2 bundles, pass the expected `context` (escrow/parties/hashes from
 * the on-chain escrow): a mismatch throws before decryption, and a bundle
 * whose stored context was tampered with fails GCM authentication.
 * Throws on any mismatch — callers must treat a throw as "do not accept".
 */
export function open(bundle, buyerPrivateKeyB64, expectedCommitment = bundle.commitment, context = null) {
  const expectedCtx = normalizeContext(context);
  const bundleCtx = normalizeContext(bundle.context);
  if (bundle.v === 2 && !bundleCtx) throw new Error("v2 bundle is missing its context");
  const version = bundle.v ?? 1;
  if (expectedCtx
      && encodeContext(expectedCtx, version) !== encodeContext(bundleCtx, version)) {
    throw new Error(
      `context mismatch: bundle was sealed for ${JSON.stringify(bundleCtx)}, `
      + `expected ${JSON.stringify(expectedCtx)}`,
    );
  }
  const ctx = bundle.v >= 2 ? bundleCtx : null;
  const priv = createPrivateKey({
    key: Buffer.from(buyerPrivateKeyB64, "base64"), type: "pkcs8", format: "der",
  });
  const ephPub = createPublicKey({
    key: Buffer.from(bundle.ephemeralPublicKey, "base64"), type: "spki", format: "der",
  });
  const shared = diffieHellman({ privateKey: priv, publicKey: ephPub });
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveKey(shared, Buffer.from(bundle.salt, "base64"), ctx, version),
    Buffer.from(bundle.iv, "base64"),
  );
  const encoded = encodeContext(ctx, version);
  if (encoded) decipher.setAAD(Buffer.from(encoded, "utf8"));
  decipher.setAuthTag(Buffer.from(bundle.tag, "base64"));
  const payload = Buffer.concat([
    decipher.update(Buffer.from(bundle.ciphertext, "base64")),
    decipher.final(),
  ]);
  // v3: salt comes out of the encrypted payload; the commitment check
  // is SHA-256(salt || plaintext). v1/v2 legacy: unsalted plaintext hash.
  let plaintext, actual;
  if (version >= 3) {
    const unframed = unframeV3(payload);
    plaintext = unframed.plaintext;
    actual = commitmentOf(plaintext, unframed.commitmentSalt);
  } else {
    plaintext = payload;
    actual = sha256hex(plaintext);
  }
  if (actual !== expectedCommitment) {
    throw new Error(`commitment mismatch: plaintext hashes to ${actual}, expected ${expectedCommitment}`);
  }
  return plaintext;
}
