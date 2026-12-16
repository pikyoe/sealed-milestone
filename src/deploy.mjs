// Deploy the SealedMilestone WASM to Stellar testnet via the JS SDK.
// (Equivalent to `stellar contract deploy`; JS path works behind proxies
// that the CLI does not honor.) Deployer secret is saved mode-600 locally
// in .secrets.json (gitignored) and never printed.
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import {
  Keypair, Networks, Operation, TransactionBuilder, BASE_FEE, Address, rpc,
} from "@stellar/stellar-sdk";
import { TESTNET, friendbot } from "./client.mjs";

const server = new rpc.Server(TESTNET.rpcUrl);
const wasmPath = new URL("../target/wasm32v1-none/release/sealed_milestone.wasm", import.meta.url);
const wasm = readFileSync(wasmPath);
const wasmHash = createHash("sha256").update(wasm).digest();

let deployer;
const secretsPath = new URL("../.secrets.json", import.meta.url);
if (existsSync(secretsPath)) {
  deployer = Keypair.fromSecret(JSON.parse(readFileSync(secretsPath, "utf8")).deployerSecret);
} else {
  deployer = Keypair.random();
  writeFileSync(secretsPath, JSON.stringify({ deployerSecret: deployer.secret() }));
  chmodSync(secretsPath, 0o600);
  await friendbot(deployer.publicKey());
}
console.log("deployer", deployer.publicKey(), "wasm sha256", wasmHash.toString("hex"));

async function submit(op) {
  const account = await server.getAccount(deployer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
  }).addOperation(op).setTimeout(180).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(deployer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(JSON.stringify(sent.errorResult));
  let result = await server.getTransaction(sent.hash);
  for (let i = 0; i < 40 && result.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    result = await server.getTransaction(sent.hash);
  }
  if (result.status !== "SUCCESS") throw new Error(`tx ${sent.hash}: ${result.status}`);
  return { hash: sent.hash, returnValue: result.returnValue };
}

const upload = await submit(Operation.uploadContractWasm({ wasm }));
console.log("wasm uploaded", upload.hash);

const salt = randomBytes(32);
const create = await submit(Operation.createCustomContract({
  address: new Address(deployer.publicKey()),
  wasmHash,
  salt,
}));
const { scValToNative } = await import("@stellar/stellar-sdk");
const contractId = scValToNative(create.returnValue);
console.log("contract", contractId, "deploy tx", create.hash);

writeFileSync(new URL("../deployment.json", import.meta.url), JSON.stringify({
  network: "testnet",
  contractId,
  deployer: deployer.publicKey(),
  wasmSha256: wasmHash.toString("hex"),
  uploadTx: upload.hash,
  deployTx: create.hash,
}, null, 2));
console.log("deployment.json written");
