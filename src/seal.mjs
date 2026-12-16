// Sealed bundle crypto: encrypt a deliverable to the buyer's X25519 key.
// Commitment = SHA-256(plaintext), recorded on-chain before funding.
// Buyer decrypts after reveal and checks the plaintext hashes to the
// commitment — the seller cannot swap the deliverable after being funded,
// and the buyer cannot read it before the seller chooses to reveal.
import {
  createHash, createCipheriv, createDecipheriv, diffieHellman,
  generateKeyPairSync, hkdfSync, randomBytes, createPublicKey, createPrivateKey,
} from "node:crypto";

export const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");

export function generateSealKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
  };
}

function deriveKey(shared, salt) {
  return Buffer.from(hkdfSync("sha256", shared, salt, "sealed-milestone-v1", 32));
}

/** Encrypt plaintext (Buffer) to buyer public key (base64 SPKI DER). */
export function seal(plaintext, buyerPublicKeyB64) {
  const eph = generateKeyPairSync("x25519");
  const buyerPub = createPublicKey({
    key: Buffer.from(buyerPublicKeyB64, "base64"), type: "spki", format: "der",
  });
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: buyerPub });
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(shared, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const bundle = {
    v: 1,
    alg: "X25519+HKDF-SHA256+AES-256-GCM",
    ephemeralPublicKey: eph.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    commitment: sha256hex(plaintext),
  };
  bundle.bundleHash = sha256hex(Buffer.from(JSON.stringify(bundle)));
  return bundle;
}

/** Decrypt a bundle with buyer private key; verifies commitment. */
export function open(bundle, buyerPrivateKeyB64, expectedCommitment = bundle.commitment) {
  const priv = createPrivateKey({
    key: Buffer.from(buyerPrivateKeyB64, "base64"), type: "pkcs8", format: "der",
  });
  const ephPub = createPublicKey({
    key: Buffer.from(bundle.ephemeralPublicKey, "base64"), type: "spki", format: "der",
  });
  const shared = diffieHellman({ privateKey: priv, publicKey: ephPub });
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveKey(shared, Buffer.from(bundle.salt, "base64")),
    Buffer.from(bundle.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(bundle.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(bundle.ciphertext, "base64")),
    decipher.final(),
  ]);
  const actual = sha256hex(plaintext);
  if (actual !== expectedCommitment) {
    throw new Error(`commitment mismatch: plaintext hashes to ${actual}, expected ${expectedCommitment}`);
  }
  return plaintext;
}
