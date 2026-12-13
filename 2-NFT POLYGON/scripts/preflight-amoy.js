// Read-only readiness check for deploying to Polygon Amoy. Sends NO transactions, prints NO private keys.
const { ethers } = require("ethers");
require("dotenv").config();
const { estimateTotalGas, computeCost, gwei, pol, SAFETY_MARGIN_PERCENT } = require("./lib/deploy-cost");

const AMOY_CHAIN_ID = 80002n;
const RPC_URL = process.env.AMOY_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com";
const KEY_RE = /^0x[0-9a-fA-F]{64}$/;

async function main() {
  const key = process.env.DEPLOYER_PRIVATE_KEY;
  if (!KEY_RE.test(key || "")) {
    throw new Error('DEPLOYER_PRIVATE_KEY is missing in .env. Run "npm run wallets:create" first.');
  }
  const deployer = new ethers.Wallet(key).address;
  let oracle = deployer;
  if (process.env.ORACLE_ADDRESS) oracle = ethers.getAddress(process.env.ORACLE_ADDRESS);
  else if (KEY_RE.test(process.env.ORACLE_PRIVATE_KEY || "")) oracle = new ethers.Wallet(process.env.ORACLE_PRIVATE_KEY).address;

  // Raw eth_chainId with a hard timeout: ethers retries forever when the RPC is unreachable.
  let chainId;
  try {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = await response.json();
    if (json.error) throw new Error(json.error.message);
    chainId = BigInt(json.result);
  } catch (error) {
    throw new Error(`Cannot reach RPC ${RPC_URL}: ${error.cause?.code || error.message}`);
  }
  if (chainId !== AMOY_CHAIN_ID) throw new Error(`Expected Polygon Amoy (${AMOY_CHAIN_ID}), RPC reports chain ${chainId}.`);
  const provider = new ethers.JsonRpcProvider(RPC_URL, Number(AMOY_CHAIN_ID), { staticNetwork: true });
  console.log(`RPC:      ${RPC_URL}`);
  console.log(`Chain ID: ${chainId} (Polygon Amoy)`);

  const [deployerBalance, oracleBalance, feeData] = await Promise.all([
    provider.getBalance(deployer),
    provider.getBalance(oracle),
    provider.getFeeData(),
  ]);
  console.log(`\nDeployer: ${deployer}  balance ${pol(deployerBalance)}`);
  console.log(`Oracle:   ${oracle}  balance ${pol(oracleBalance)}${oracle === deployer ? " (same as deployer)" : ""}`);
  console.log(
    `\nFee data: gasPrice ${gwei(feeData.gasPrice)} | maxFeePerGas ${gwei(feeData.maxFeePerGas)} | maxPriorityFeePerGas ${gwei(feeData.maxPriorityFeePerGas)}`,
  );

  const estimate = await estimateTotalGas(provider, deployer);
  const g = estimate.gas;
  const students = BigInt(estimate.students);
  console.log(`\nGas estimate (${estimate.source === "eth_estimateGas" ? "eth_estimateGas on Amoy for the deployments" : "locally measured numbers"}):`);
  console.log(`  PortunusCoin deploy          ${g.portunusDeploy}`);
  console.log(`  SentientNodes deploy         ${g.sentientNodesDeploy}`);
  console.log(`  setAIOracle                  ${g.setAIOracle} (local measurement)`);
  console.log(`  setStudentVerification x${estimate.students}    ${g.setStudentVerification * students} (local measurement, ${g.setStudentVerification} each)`);
  console.log(`  TOTAL                        ${g.total}`);
  if (estimate.note) console.log(`  NOTE: ${estimate.note}`);

  const cost = computeCost(g.total, feeData);
  console.log(`\nCost at maxFeePerGas (worst case): ${pol(cost.worst)}  (+${SAFETY_MARGIN_PERCENT}% = ${pol(cost.worstWithMargin)})`);
  console.log(`Cost at gasPrice (typical):        ${pol(cost.typical)}  (+${SAFETY_MARGIN_PERCENT}% = ${pol(cost.typicalWithMargin)})`);

  if (deployerBalance >= cost.required) {
    console.log(`\nREADY: ${deployer} holds enough POL (needs ${pol(cost.required)}).`);
  } else {
    const missing = Number(ethers.formatEther(cost.required - deployerBalance)).toFixed(3);
    console.log(`\nNEED ${missing} more POL for ${deployer}`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
