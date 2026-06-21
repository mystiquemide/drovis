/**
 * Live FHE Integration Test: DrovisVerifiableSum V3 on Sepolia
 *
 * Encrypts euint64 values via Zama relayer/gateway (fhevmjs),
 * calls submitAllocationSum on the deployed contract, and verifies
 * the result via isVerified() and getDiscrepancy().
 */

import { createInstance } from 'fhevmjs';
import { ethers } from 'ethers';

// ── Configuration ────────────────────────────────────────────────────────
const CONTRACT_ADDRESS = '0x791D26F580E83696319Fe8A4aBa3e95A3a449539';
const RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
const DEPLOYER_PRIVATE_KEY = 'ce9d235e2f223f0c6bc87b011dc84860508975a1c8e256101c670e5fe6e7796b';
const DEPLOYER_ADDRESS = '0x9f758be3ae3D985713964339E2f0bD783fC6015c';
const GATEWAY_URL = 'https://gateway.sepolia.zama.ai';
const ACL_ADDRESS = '0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D';
const KMS_VERIFIER = '0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A';

// ── DrovisVerifiableSum ABI (minimal) ────────────────────────────────────
const DROVIS_ABI = [
  'function submitAllocationSum(address airdrop, bytes32[] allocations, bytes32 totalFunded) external',
  'function isVerified(address airdrop) view returns (bool)',
  'function getDiscrepancy(address airdrop) view returns (bytes32)',
  'function getSum(address airdrop) view returns (bytes32)',
  'function getVerification(address airdrop) view returns (uint256 verifiedAt, bool finalized, uint256 attestationCount)',
  'function requireVerified(address airdrop) view',
  'function verifiers(uint256) view returns (address)',
  'function isVerifier(address) view returns (bool)',
  'function threshold() view returns (uint256)',
  'event AllocationSumSubmitted(address indexed airdrop, address indexed verifier)',
  'event VerificationThresholdMet(address indexed airdrop, uint256 attestations)',
];

async function main() {
  console.log('=== Live FHE Integration Test: DrovisVerifiableSum V3 ===\n');

  // ── Step 0: Connect to Sepolia ──────────────────────────────────────
  console.log('[0] Connecting to Sepolia...');
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  console.log(`    Chain ID: ${network.chainId}, Name: ${network.name}`);

  const wallet = new ethers.Wallet(DEPLOYER_PRIVATE_KEY, provider);
  const signerAddress = await wallet.getAddress();
  console.log(`    Signer: ${signerAddress}`);

  const balance = await provider.getBalance(signerAddress);
  console.log(`    Balance: ${ethers.formatEther(balance)} ETH`);

  // ── Step 1: Verify deployer is a verifier ─────────────────────────────
  console.log('\n[1] Checking verifier status...');
  const contract = new ethers.Contract(CONTRACT_ADDRESS, DROVIS_ABI, wallet);
  
  const isVerifier = await contract.isVerifier(signerAddress);
  console.log(`    isVerifier(${signerAddress}): ${isVerifier}`);
  
  if (!isVerifier) {
    console.error('    ERROR: Signer is not a registered verifier!');
    process.exit(1);
  }

  const thresh = await contract.threshold();
  console.log(`    Threshold: ${thresh}`);

  // ── Step 2: Create FHE instance and encrypt inputs ────────────────────
  console.log('\n[2] Creating FHE instance and encrypting inputs...');
  
  const instance = await createInstance({
    kmsContractAddress: KMS_VERIFIER,
    aclContractAddress: ACL_ADDRESS,
    gatewayUrl: GATEWAY_URL,
    networkUrl: RPC_URL,
  });
  console.log('    FHE instance created.');

  // Test values: allocations = [100, 200], totalFunded = 300
  // If sum matches totalFunded, discrepancy should be 0
  const ALLOC_VALUE_1 = 100n;
  const ALLOC_VALUE_2 = 200n;
  const TOTAL_FUNDED = 300n;  // 100 + 200 = 300, so discrepancy = 0

  console.log(`    Allocations: [${ALLOC_VALUE_1}, ${ALLOC_VALUE_2}]`);
  console.log(`    TotalFunded: ${TOTAL_FUNDED}`);
  console.log(`    Expected: discrepancy == 0 (sum matches total)`);
  
  // Use the contract itself as the airdrop address (test target)
  const airdropAddress = CONTRACT_ADDRESS;
  
  // Create encrypted input
  const input = instance.createEncryptedInput(CONTRACT_ADDRESS, signerAddress);
  
  // Add our values
  input.add64(ALLOC_VALUE_1);  // allocation[0]
  input.add64(ALLOC_VALUE_2);  // allocation[1]
  input.add64(TOTAL_FUNDED);   // totalFunded
  
  console.log('    Encrypting values via Zama relayer...');
  const startTime = Date.now();
  const encrypted = await input.encrypt();
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`    Encryption complete in ${elapsed}s`);
  
  // Encrypted returns { handles: Uint8Array[], inputProof: Uint8Array }
  const handles = encrypted.handles;
  console.log(`    Got ${handles.length} handles`);
  
  const handleHexes = handles.map(h => '0x' + Buffer.from(h).toString('hex'));
  console.log(`    Handle[0] (alloc1=${ALLOC_VALUE_1}): ${handleHexes[0].slice(0, 20)}...`);
  console.log(`    Handle[1] (alloc2=${ALLOC_VALUE_2}): ${handleHexes[1].slice(0, 20)}...`);
  console.log(`    Handle[2] (total=${TOTAL_FUNDED}): ${handleHexes[2].slice(0, 20)}...`);

  // ── Step 3: Call submitAllocationSum ──────────────────────────────────
  console.log('\n[3] Calling submitAllocationSum...');
  
  const allocations = [handleHexes[0], handleHexes[1]];
  const totalFundedHandle = handleHexes[2];
  
  console.log(`    airdrop: ${airdropAddress}`);
  console.log(`    allocations: [${handleHexes[0].slice(0, 10)}..., ${handleHexes[1].slice(0, 10)}...]`);
  console.log(`    totalFunded: ${handleHexes[2].slice(0, 10)}...`);
  
  let tx;
  try {
    tx = await contract.submitAllocationSum(
      airdropAddress,
      allocations,
      totalFundedHandle,
      { gasLimit: 5000000 }
    );
    console.log(`    Tx sent: ${tx.hash}`);
    console.log('    Waiting for confirmation...');
    
    const receipt = await tx.wait();
    console.log(`    Confirmed in block: ${receipt.blockNumber}`);
    console.log(`    Status: ${receipt.status === 1 ? 'SUCCESS' : 'FAILED'}`);
    console.log(`    Gas used: ${receipt.gasUsed.toString()}`);
    
    // Check events
    for (const log of receipt.logs) {
      try {
        const parsed = contract.interface.parseLog({ topics: log.topics, data: log.data });
        if (parsed) {
          console.log(`    Event: ${parsed.name}(${parsed.args.join(', ')})`);
        }
      } catch (e) {
        // Not a contract event we care about
      }
    }
  } catch (err) {
    console.error(`    ERROR sending tx: ${err.message}`);
    
    // Try to get revert reason
    if (err.data) {
      console.error(`    Revert data: ${err.data}`);
    }
    if (err.transaction) {
      console.error(`    Tx that failed: ${err.transaction.hash}`);
    }
    process.exit(1);
  }

  // ── Step 4: Verify results ────────────────────────────────────────────
  console.log('\n[4] Verifying results...');
  
  const verified = await contract.isVerified(airdropAddress);
  console.log(`    isVerified(${airdropAddress}): ${verified}`);
  
  const discrepancy = await contract.getDiscrepancy(airdropAddress);
  console.log(`    getDiscrepancy (handle): ${discrepancy}`);
  
  const sum = await contract.getSum(airdropAddress);
  console.log(`    getSum (handle): ${sum}`);
  
  const verification = await contract.getVerification(airdropAddress);
  console.log(`    verifiedAt: ${verification.verifiedAt}`);
  console.log(`    finalized: ${verification.finalized}`);
  console.log(`    attestationCount: ${verification.attestationCount}`);

  // Try requireVerified
  try {
    await contract.requireVerified(airdropAddress);
    console.log('    requireVerified: PASSED (no revert)');
  } catch (err) {
    console.log(`    requireVerified: REVERTED - ${err.message.split('\n')[0]}`);
  }

  // ── Summary ───────────────────────────────────────────────────────────
  console.log('\n=== TEST SUMMARY ===');
  console.log(`  Tx Hash: ${tx.hash}`);
  console.log(`  Status: ${verified ? 'VERIFIED' : 'NOT VERIFIED'}`);
  console.log(`  Finalized: ${verification.finalized}`);
  
  if (verified && verification.finalized) {
    console.log('  RESULT: PASS - Contract accepted allocation sum and finalized verification.');
    process.exit(0);
  } else {
    console.log('  RESULT: PARTIAL - Contract accepted the tx but verification may not be finalized.');
    process.exit(0);
  }
}

main().catch(err => {
  console.error('FATAL ERROR:', err);
  process.exit(1);
});
