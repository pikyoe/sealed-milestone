// Minimal Soroban client for the SealedMilestone contract (testnet default).
import {
  Contract, Keypair, Networks, TransactionBuilder, BASE_FEE,
  nativeToScVal, scValToNative, rpc,
} from "@stellar/stellar-sdk";

export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  passphrase: Networks.TESTNET,
  // Native XLM Stellar Asset Contract on testnet.
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  // Circle USDC SAC on testnet (7 decimals).
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};

export async function friendbot(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${publicKey}`);
  if (!res.ok) throw new Error(`friendbot failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export class SealedMilestoneClient {
  constructor(contractId, network = TESTNET) {
    this.contract = new Contract(contractId);
    this.contractId = contractId;
    this.server = new rpc.Server(network.rpcUrl);
    this.passphrase = network.passphrase;
  }

  /** Invoke a contract function, signed by `keypair`. Returns {hash, value}. */
  async invoke(keypair, method, args = []) {
    const account = await this.server.getAccount(keypair.publicKey());
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE, networkPassphrase: this.passphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(120)
      .build();
    const prepared = await this.server.prepareTransaction(tx);
    prepared.sign(keypair);
    const sent = await this.server.sendTransaction(prepared);
    if (sent.status === "ERROR") {
      throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
    }
    let result = await this.server.getTransaction(sent.hash);
    for (let i = 0; i < 30 && result.status === "NOT_FOUND"; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      result = await this.server.getTransaction(sent.hash);
    }
    if (result.status !== "SUCCESS") {
      throw new Error(`tx ${sent.hash} status ${result.status}`);
    }
    return {
      hash: sent.hash,
      value: result.returnValue ? scValToNative(result.returnValue) : null,
    };
  }

  /** Read-only simulation (no signature, no fee). */
  async read(sourcePublicKey, method, args = []) {
    const account = await this.server.getAccount(sourcePublicKey);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE, networkPassphrase: this.passphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(60)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (!sim.result) throw new Error(`simulation failed: ${JSON.stringify(sim.error)}`);
    return scValToNative(sim.result.retval);
  }

  create(seller, { buyer, arbiter, token, amount, deliverableHash, termsHash,
                   fundDeadline, revealDeadline, reviewWindow, disputeWindow = 14 * 86400 }) {
    return this.invoke(seller, "create", [
      nativeToScVal(seller.publicKey(), { type: "address" }),
      nativeToScVal(buyer, { type: "address" }),
      nativeToScVal(arbiter, { type: "address" }),
      nativeToScVal(token, { type: "address" }),
      nativeToScVal(BigInt(amount), { type: "i128" }),
      nativeToScVal(Buffer.from(deliverableHash, "hex"), { type: "bytes" }),
      nativeToScVal(Buffer.from(termsHash, "hex"), { type: "bytes" }),
      nativeToScVal(BigInt(fundDeadline), { type: "u64" }),
      nativeToScVal(BigInt(revealDeadline), { type: "u64" }),
      nativeToScVal(BigInt(reviewWindow), { type: "u64" }),
      nativeToScVal(BigInt(disputeWindow), { type: "u64" }),
    ]);
  }
  // expectedArbiter is the buyer's explicit consent: the contract
  // rejects funding if it differs from the arbiter named at create.
  fund(buyer, id, expectedArbiter) {
    return this.invoke(buyer, "fund", [
      nativeToScVal(BigInt(id), { type: "u64" }),
      nativeToScVal(expectedArbiter, { type: "address" }),
    ]);
  }
  cancel(caller, id) {
    return this.invoke(caller, "cancel", [
      nativeToScVal(BigInt(id), { type: "u64" }),
      nativeToScVal(caller.publicKey(), { type: "address" }),
    ]);
  }
  reveal(seller, id, bundleHash) {
    return this.invoke(seller, "reveal", [
      nativeToScVal(BigInt(id), { type: "u64" }),
      nativeToScVal(Buffer.from(bundleHash, "hex"), { type: "bytes" }),
    ]);
  }
  accept(buyer, id) { return this.invoke(buyer, "accept", [nativeToScVal(BigInt(id), { type: "u64" })]); }
  dispute(buyer, id, reasonHash) {
    return this.invoke(buyer, "dispute", [
      nativeToScVal(BigInt(id), { type: "u64" }),
      nativeToScVal(Buffer.from(reasonHash, "hex"), { type: "bytes" }),
    ]);
  }
  resolve(arbiter, id, sellerBps) {
    return this.invoke(arbiter, "resolve", [
      nativeToScVal(BigInt(id), { type: "u64" }),
      nativeToScVal(sellerBps, { type: "u32" }),
    ]);
  }
  claimTimeout(anyone, id) {
    return this.invoke(anyone, "claim_timeout", [nativeToScVal(BigInt(id), { type: "u64" })]);
  }
  get(source, id) { return this.read(source, "get", [nativeToScVal(BigInt(id), { type: "u64" })]); }
  count(source) { return this.read(source, "count", []); }
}

export { Keypair };
