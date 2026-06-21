import { createPublicClient, http, getAddress as viemGetAddress, type Address } from "viem";
import { sepolia } from "viem/chains";

const CONTRACT_ADDRESS = viemGetAddress("0x791D26F580E83696319Fe8A4aBA3e95A3a449539") as Address;
const DEPLOY_TX = "0x6eb7e275697254f9ad4407e071336fcb14241d66fed09592c6ea7d6593b94376";

const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

async function main() {
  const client = createPublicClient({
    chain: sepolia,
    transport: http(RPC_URL),
  });

  // 1. Check bytecode
  console.log("=== 1. BYTECODE CHECK ===");
  const code = await client.getCode({ address: CONTRACT_ADDRESS });
  console.log(`Bytecode length: ${code ? code.length : 0} chars`);
  console.log(`Code present: ${code !== undefined && code !== "0x"}`);

  // 2. Check deployment TX
  console.log("\n=== 2. DEPLOYMENT TX ===");
  try {
    const receipt = await client.getTransactionReceipt({ hash: DEPLOY_TX as `0x${string}` });
    console.log(`Block: ${receipt.blockNumber}`);
    console.log(`Status: ${receipt.status}`);
    console.log(`Contract: ${receipt.contractAddress}`);
    console.log(`From: ${receipt.from}`);
    console.log(`To: ${receipt.to}`);
    console.log(`Gas used: ${receipt.gasUsed}`);
  } catch (e: any) {
    console.log(`Error: ${e.message}`);
  }

  // 3. Read view functions
  console.log("\n=== 3. READ FUNCTIONS ===");

  const minimalAbi = [
    { name: "threshold", type: "function", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
    { name: "merkleRoot", type: "function", inputs: [], outputs: [{ type: "bytes32" }], stateMutability: "view" },
    { name: "verifiers", type: "function", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
    { name: "isVerifier", type: "function", inputs: [{ type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
    { name: "isVerified", type: "function", inputs: [{ type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
    { name: "getVerification", type: "function", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }, { type: "bool" }, { type: "uint256" }], stateMutability: "view" },
  ] as const;

  // threshold
  try {
    const threshold = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "threshold",
    });
    console.log(`threshold(): ${threshold}`);
  } catch (e: any) {
    console.log(`threshold() error: ${e.shortMessage || e.message}`);
  }

  // merkleRoot
  try {
    const merkleRoot = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "merkleRoot",
    });
    console.log(`merkleRoot(): ${merkleRoot}`);
  } catch (e: any) {
    console.log(`merkleRoot() error: ${e.shortMessage || e.message}`);
  }

  // verifiers(0)
  try {
    const v0 = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "verifiers",
      args: [0n],
    });
    console.log(`verifiers(0): ${v0}`);
  } catch (e: any) {
    console.log(`verifiers(0) error: ${e.shortMessage || e.message}`);
  }

  // isVerifier for deployer
  const deployer = viemGetAddress("0x9f758be3ae3d985713964339e2f0bd783fc6015c") as Address;
  try {
    const isV = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "isVerifier",
      args: [deployer],
    });
    console.log(`isVerifier(deployer: ${deployer}): ${isV}`);
  } catch (e: any) {
    console.log(`isVerifier error: ${e.shortMessage || e.message}`);
  }

  // isVerified for a test address
  const testAirdrop = viemGetAddress("0x0000000000000000000000000000000000000001") as Address;
  try {
    const isV = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "isVerified",
      args: [testAirdrop],
    });
    console.log(`isVerified(0x...01): ${isV}`);
  } catch (e: any) {
    console.log(`isVerified error: ${e.shortMessage || e.message}`);
  }

  try {
    const v = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: minimalAbi,
      functionName: "getVerification",
      args: [testAirdrop],
    });
    console.log(`getVerification(0x...01): verifiedAt=${v[0]}, finalized=${v[1]}, attestCount=${v[2]}`);
  } catch (e: any) {
    console.log(`getVerification error: ${e.shortMessage || e.message}`);
  }

  // 4. Check coprocessor state
  console.log("\n=== 4. COPROCESSOR CHECK ===");
  const ACL = viemGetAddress("0xf0Ff421663Fed9e4563579169632ee2434b7b94a") as Address;
  const COPROC = viemGetAddress("0x92C9E9A9e651744f00D29067C0060583d1599F9a") as Address;
  const KMSV = viemGetAddress("0xbE0E56787d7dC35CbD76220b17Be381Ed9b7AE2f") as Address;

  for (const [n, addr] of [["ACL", ACL], ["Coprocessor", COPROC], ["KMSVerifier", KMSV]] as const) {
    const c = await client.getCode({ address: addr });
    console.log(`${n} (${addr}): code=${c ? c.length : 0} chars, deployed=${c !== undefined && c !== "0x"}`);
  }

  // 5. Check block info
  console.log("\n=== 5. BLOCK INFO ===");
  const latestBlock = await client.getBlockNumber();
  console.log(`Latest block: ${latestBlock}`);

  try {
    const block = await client.getBlock({ blockNumber: 11106570n });
    console.log(`Block 11106570 timestamp: ${new Date(Number(block.timestamp) * 1000).toISOString()}`);
    console.log(`Block 11106570 hash: ${block.hash}`);
  } catch (e: any) {
    console.log(`Block error: ${e.shortMessage || e.message}`);
  }
}

main().catch(console.error);
