// Chain-bound bundle verification (audit 2026-12-28).
//
// The bundle file alone proves nothing: a seller can seal one bundle and
// anchor a different bundle_hash on-chain, or type a commitment by hand
// that matches their garbage. These helpers compare the bundle against
// the escrow as read from the chain — commitment, terms, parties,
// escrow id, and the anchored bundle_hash — before any decryption or
// accept. Pure functions over plain objects so they are unit-testable
// without a network; cli.mjs feeds them the RPC `get` result.
import { normalizeContext, verifyBundleHash } from "./seal.mjs";

const hex = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return v.toLowerCase();
  // Buffer / Uint8Array from scValToNative
  return Buffer.from(v).toString("hex");
};
const ZERO_HASH = "00".repeat(32);

/** Context the bundle must carry, derived from the on-chain escrow. */
export function contextFromEscrow(escrow, id) {
  return normalizeContext({
    escrowId: String(id),
    seller: escrow.seller,
    buyer: escrow.buyer,
    commitment: hex(escrow.deliverable_hash),
    termsHash: hex(escrow.terms_hash),
  });
}

/**
 * Assert a bundle matches the on-chain escrow. Throws with a specific
 * reason on any mismatch; returns the expected context on success.
 * `requireAnchored` (verify/accept after reveal) also demands the
 * bundle's hash equals the bundle_hash anchored at reveal — the check
 * that catches "send one bundle, anchor another".
 */
export function assertBundleMatchesEscrow(bundle, escrow, id,
                                          { requireAnchored = true } = {}) {
  if (!verifyBundleHash(bundle)) {
    throw new Error(
      "bundleHash mismatch: this bundle file does not hash to its stated "
      + "bundleHash — it was modified after sealing. Do not accept.");
  }
  const commitment = hex(escrow.deliverable_hash);
  if (bundle.commitment !== commitment) {
    throw new Error(
      `commitment mismatch vs chain: bundle claims ${bundle.commitment}, `
      + `escrow #${id} committed ${commitment}. Do not accept.`);
  }
  const expected = contextFromEscrow(escrow, id);
  const actual = normalizeContext(bundle.context);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `context mismatch vs chain: bundle was sealed for `
      + `${JSON.stringify(actual)}, escrow #${id} is `
      + `${JSON.stringify(expected)}. Do not accept.`);
  }
  const anchored = hex(escrow.bundle_hash);
  if (requireAnchored) {
    if (!anchored || anchored === ZERO_HASH) {
      throw new Error(
        `escrow #${id} has no bundle_hash anchored yet (not revealed) — `
        + "there is nothing on-chain to verify this bundle against.");
    }
    if (bundle.bundleHash !== anchored) {
      throw new Error(
        `bundle_hash mismatch vs chain: this file hashes to `
        + `${bundle.bundleHash}, escrow #${id} anchored ${anchored} at `
        + "reveal. The seller anchored a different bundle. Do not accept.");
    }
  }
  return expected;
}

/** Human-readable escrow summary shown before funding. */
export function describeEscrow(escrow, id) {
  const lines = [
    `escrow #${id} status=${escrow.status}`,
    `  seller  ${escrow.seller}`,
    `  buyer   ${escrow.buyer}`,
    `  arbiter ${escrow.arbiter}`,
    `  token   ${escrow.token}  amount ${escrow.amount} (base units)`,
    `  commitment ${hex(escrow.deliverable_hash)}`,
    `  termsHash  ${hex(escrow.terms_hash)}`,
    `  fundDeadline ${escrow.fund_deadline}  revealDeadline ${escrow.reveal_deadline}`,
    `  reviewWindow ${escrow.review_window}s  disputeWindow ${escrow.dispute_window}s`,
  ];
  return lines.join("\n");
}
