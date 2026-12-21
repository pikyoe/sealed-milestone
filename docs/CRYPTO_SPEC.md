# Sealed bundle crypto specification

Exact construction implemented in [`src/seal.mjs`](../src/seal.mjs).
Unaudited. This document exists so an independent implementation can
reproduce a bundle byte-for-byte (test vector at the bottom) and so the
limits are stated precisely, not implied.

## Primitives

- Key agreement: X25519, fresh ephemeral keypair per bundle, buyer's
  long-term seal keypair. Keys travel as base64 DER: public SPKI,
  private PKCS#8.
- KDF: HKDF-SHA256, 16-byte random salt, 32-byte output key.
- Cipher: AES-256-GCM, 12-byte random IV (nonce), 16-byte tag.
  Fresh ephemeral key + fresh salt + fresh IV per bundle, so nonce
  reuse under one key does not occur in normal operation.
- Commitment: `SHA-256(plaintext bytes)`, lowercase hex. No
  canonicalization of the deliverable itself — the exact bytes are the
  deliverable. `termsHash` is likewise `SHA-256(terms bytes)`.

## Bundle v1 (legacy, no context)

- HKDF info: the ASCII string `sealed-milestone-v1`. No AAD.
- Fields: `v:1, alg, ephemeralPublicKey, salt, iv, tag, ciphertext,
  commitment, bundleHash` (binary fields base64).
- Still accepted by `open()` for backward compatibility. New escrows
  should use v2.

## Bundle v2 (context-bound)

Context is public metadata binding the bundle to one escrow:
`{escrowId, seller, buyer, commitment, termsHash}` (any subset; in
practice pass all five — `commitment` is filled in from the plaintext
and a caller-supplied commitment that differs is rejected at seal time).

Canonical encoding, UTF-8, LF-joined, fixed field order
(`escrowId, seller, buyer, commitment, termsHash`), each present field
length-prefixed so values containing separators cannot alias another
field set:

```
sealed-milestone-context-v2
escrowId=<utf8-byte-length>:<value>
seller=<utf8-byte-length>:<value>
buyer=<utf8-byte-length>:<value>
commitment=<utf8-byte-length>:<lowercase hex>
termsHash=<utf8-byte-length>:<lowercase hex>
```

- HKDF info: `sealed-milestone-v2\n` + canonical encoding.
- AES-GCM AAD: canonical encoding bytes.
- The context object is stored in the bundle (`context` field). Editing
  it after sealing breaks both key derivation and GCM authentication.
- On open, the buyer passes the expected context read from the on-chain
  escrow; a mismatch throws before decryption. A bundle sealed for
  escrow A therefore cannot be replayed into escrow B, or to different
  parties, even though the same buyer key could decrypt it.

## bundleHash

`SHA-256` of the canonical JSON of the bundle without `bundleHash`:
fields in the order `v, alg, ephemeralPublicKey, salt, iv, tag,
ciphertext, commitment, context`, context keys re-emitted in the fixed
field order above, no whitespace. This hash is anchored on-chain by
`reveal`. It proves *which ciphertext* was revealed and when; it does
not prove the ciphertext decrypts to the commitment (the contract
cannot check that — see below).

## Verification (buyer, before accept)

1. `bundleHash` recomputes from the received bundle file and matches
   the hash anchored on-chain at reveal.
2. Decrypt with the buyer seal private key; GCM tag must verify.
3. `SHA-256(plaintext)` equals the on-chain `deliverable_hash`
   commitment recorded before funding. **Never** verify against the
   bundle's own claimed `commitment` field alone.
4. For v2, context equals the on-chain escrow's id/parties/hashes.

`node src/cli.mjs verify …` performs 1–4 and writes nothing;
`accept --bundle … --commitment …` refuses to send the accept
transaction if any check fails. Any failure ⇒ dispute within the
review window, do not accept.

## What this does and does not prove

- Confidentiality of contents: only the buyer key opens the bundle.
  Metadata (parties, amount, timing, hashes) is public on-chain.
- Integrity: plaintext matching the pre-funding commitment cannot have
  been swapped after funding.
- **No sender authentication.** Plain ECDH to a public key means anyone
  who knows the buyer's seal public key can produce a well-formed
  bundle. A garbage bundle is detectable only by step 3 above. There is
  no signature by the seller over the bundle in this version.
- **No quality judgment.** Hash equality proves the committed bytes,
  not that they are good, complete, or truthful.
- Key registration is out of band: the buyer must communicate their seal
  public key to the seller over an authenticated channel, or a
  substituted key redirects the deliverable. The contract does not
  register seal keys.
- If the buyer loses the seal private key, bundles sealed to it are
  unrecoverable; escrow funds then follow the dispute/timeout paths.
- Ciphertext location matters: bundles travel off-chain (see transport
  interface in THREAT_MODEL.md). If a bundle is posted somewhere public
  forever, a later buyer-key compromise exposes it retroactively.

## Test vector (v2, known answer)

Throwaway keys, published on purpose — never use them for a real escrow.
Pinned by `test/seal.test.mjs` ("known-answer vector").

- Plaintext: `sealed-milestone test vector deliverable\n` (41 bytes)
- Buyer public key (SPKI DER b64):
  `MCowBQYDK2VuAyEA5bmYyzcY5N3iesCeMbnXQUxfDpAyekXxAVk8KjgU/H4=`
- Buyer private key (PKCS#8 DER b64):
  `MC4CAQAwBQYDK2VuBCIEIEBzWop/yA2pj01L0c/H8d1ZrjSjlXE7yNBXtf6fTnty`
- Ephemeral private key (PKCS#8 DER b64):
  `MC4CAQAwBQYDK2VuBCIEIMhPXL5gvwzRvo5i0JgJoCkcwOsa/9Atjc9GY6FvU75x`
- Ephemeral public key (SPKI DER b64):
  `MCowBQYDK2VuAyEAF0DzJex7wXcNfN6UQoJPICJ1IYqBo6ucY81Rj+1B3y0=`
- Salt: ASCII `0123456789abcdef`; IV: ASCII `0123456789ab`
- Context: `escrowId=7, seller=GSELLER, buyer=GBUYER,
  termsHash=aaaa…aa` (64 hex chars), commitment filled from plaintext
- Commitment:
  `3d00960a80f5cf2d10ccd8f508e3d4ac68d970fa10fb3bde6d2b16048ec31ac6`
- Canonical context encoding:

  ```
  sealed-milestone-context-v2
  escrowId=1:7
  seller=7:GSELLER
  buyer=6:GBUYER
  commitment=64:3d00960a80f5cf2d10ccd8f508e3d4ac68d970fa10fb3bde6d2b16048ec31ac6
  termsHash=64:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
  ```

- Ciphertext (b64): `qsKXFvR+1kBupFgqVdxkvy3ubn++LX8CsNqN+knAUivaDoUNN8at1i4=`
- Tag (b64): `GGrMQD9mqBG21/vjz8cmbw==`
- bundleHash:
  `241384db8316c1706d6a7a858c4e5655255e432726bfd3fe11c31da36914fc38`
