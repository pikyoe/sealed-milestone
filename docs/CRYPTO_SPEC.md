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
- Commitment (v3, current): salted, `SHA-256(salt || plaintext
  bytes)`, lowercase hex, where `salt` is 32 random bytes carried
  **inside the encrypted payload** — it is not a plaintext bundle
  field and never goes on-chain, so only the buyer who opens the
  bundle learns it, at reveal. Until then the seller must keep the
  salt secret (and not lose it: without it the commitment cannot be
  re-derived). Salting stops an observer dictionary-guessing a
  predictable deliverable from the public commitment. This commitment
  salt is distinct from the 16-byte HKDF salt above. No
  canonicalization of the deliverable itself — the exact bytes are the
  deliverable. `termsHash` is `SHA-256(terms bytes)`.
- Commitment (v1/v2, legacy): unsalted `SHA-256(plaintext bytes)`.
  Legacy bundles still open and verify, but a predictable deliverable
  can be guessed from the public commitment; new escrows should use
  v3.

## Bundle v1 (legacy, no context)

- HKDF info: the ASCII string `sealed-milestone-v1`. No AAD.
- Fields: `v:1, alg, ephemeralPublicKey, salt, iv, tag, ciphertext,
  commitment, bundleHash` (binary fields base64).
- Still accepted by `open()` for backward compatibility. New escrows
  should use v3 (below).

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

## Bundle v3 (salted commitment)

Same context binding as v2, with the salted commitment above: the
32-byte commitment salt travels inside the encrypted payload alongside
the plaintext, so opening the bundle yields both, and verification
recomputes `SHA-256(salt || plaintext)` against the on-chain
commitment. The salt is secret until reveal — publishing it early
would defeat the salting — and the seller must retain it until the
bundle is sealed. Legacy v1/v2 bundles (unsalted commitment) remain
openable; see Verification for how each version is checked.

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
3. The commitment recomputes to the on-chain `deliverable_hash`
   recorded before funding: `SHA-256(salt || plaintext)` for v3
   (salt from inside the decrypted payload), `SHA-256(plaintext)` for
   legacy v1/v2. **Never** verify against the bundle's own claimed
   `commitment` field alone.
4. For v2/v3, context equals the on-chain escrow's id/parties/hashes.

`node src/cli.mjs verify …` performs 1–4 and writes nothing;
`accept --bundle …` refuses to send the accept transaction if any
check fails. Both can read the escrow from chain via `--id`, so the
commitment/context checked are the on-chain values rather than
hand-copied ones. Any failure ⇒ dispute within the review window, do
not accept. Note that by then the buyer already holds the plaintext:
a dispute contests payment, it cannot un-deliver the content, and the
on-chain reason hash is a commitment to a reason, not evidence. An
arbiter judging the dispute needs the sealed bundle + the buyer's
seal key, or plaintext + salt + commitment/terms, off-chain; if the
arbiter never resolves within the dispute window, the fallback is a
neutral 50/50 split. Arbiter consent is explicit at funding —
`fund(expected_arbiter)` rejects a mismatch with the seller-proposed
arbiter — but distinct addresses do not prove independence.

## What this does and does not prove

- Confidentiality of contents: only the buyer key opens the bundle.
  Metadata (parties, amount, timing, hashes) is public on-chain.
- Integrity: plaintext (with its salt, for v3) matching the
  pre-funding commitment cannot have been swapped after funding.
  Confidentiality of a *predictable* deliverable against guessing from
  the public commitment holds only for salted v3, and only while the
  salt stays secret until reveal.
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
