// Shared helpers for estimating what scripts/deploy-amoy.js will cost on Polygon Amoy.
// Used by scripts/preflight-amoy.js and scripts/deploy-amoy.js. Never touches private keys.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const MINT_PRICE = ethers.parseUnits("50", 18);
const SAFETY_MARGIN_PERCENT = 20n;
// Any non-zero address works: the SentientNodes constructor only stores it.
const PLACEHOLDER_TOKEN = "0x000000000000000000000000000000000000dEaD";

// Gas measured locally by test/DeploymentGas.test.js (in-process Hardhat network, same solc
// settings). Re-run `npx hardhat test test/DeploymentGas.test.js` and update if the contracts change.
const MEASURED_GAS = {
  portunusDeploy: 1_191_036n,
  sentientNodesDeploy: 2_395_219n,
  setAIOracle: 30_067n,
  setStudentVerification: 47_849n, // per student (storage 0 -> true)
};

function loadArtifact(name) {
  const file = path.join(__dirname, "..", "..", "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Compiled artifact missing for ${name}. Run "npm run compile" first.`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function initialStudentCount() {
  return (process.env.INITIAL_STUDENTS || "").split(",").map((s) => s.trim()).filter(Boolean).length;
}

async function estimateDeployTx(provider, from, artifactName, args) {
  const artifact = loadArtifact(artifactName);
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode);
  const tx = await factory.getDeployTransaction(...args);
  return provider.estimateGas({ from, data: tx.data });
}

/**
 * Returns { gas: {portunusDeploy, sentientNodesDeploy, setAIOracle, setStudentVerification, total},
 *           students, source: "eth_estimateGas" | "local", note }.
 * Deployments are estimated on-chain with eth_estimateGas; the two admin calls need deployed
 * contracts, so they always use the locally measured numbers. If estimation fails (typically a
 * zero-balance account) everything falls back to the local numbers.
 */
async function estimateTotalGas(provider, from, students = initialStudentCount()) {
  let portunusDeploy;
  let sentientNodesDeploy;
  let source = "eth_estimateGas";
  let note = "";
  try {
    portunusDeploy = await estimateDeployTx(provider, from, "PortunusCoin", []);
    sentientNodesDeploy = await estimateDeployTx(provider, from, "SentientNodes", [PLACEHOLDER_TOKEN, MINT_PRICE]);
  } catch (error) {
    source = "local";
    portunusDeploy = MEASURED_GAS.portunusDeploy;
    sentientNodesDeploy = MEASURED_GAS.sentientNodesDeploy;
    note = `eth_estimateGas failed (${String(error.shortMessage || error.message).slice(0, 120)}); using locally measured gas numbers.`;
  }
  const count = BigInt(students);
  const total =
    portunusDeploy + sentientNodesDeploy + MEASURED_GAS.setAIOracle + MEASURED_GAS.setStudentVerification * count;
  return {
    gas: {
      portunusDeploy,
      sentientNodesDeploy,
      setAIOracle: MEASURED_GAS.setAIOracle,
      setStudentVerification: MEASURED_GAS.setStudentVerification,
      total,
    },
    students: Number(count),
    source,
    note,
  };
}

/** Cost in wei at worst case (maxFeePerGas) and typical (gasPrice), each with the safety margin. */
function computeCost(totalGas, feeData) {
  const gasPrice = feeData.gasPrice ?? feeData.maxFeePerGas ?? 0n;
  const maxFee = feeData.maxFeePerGas ?? gasPrice;
  const typical = totalGas * gasPrice;
  const worst = totalGas * maxFee;
  const withMargin = (value) => (value * (100n + SAFETY_MARGIN_PERCENT)) / 100n;
  return {
    typical,
    worst,
    typicalWithMargin: withMargin(typical),
    worstWithMargin: withMargin(worst),
    required: withMargin(worst > typical ? worst : typical),
  };
}

const gwei = (v) => (v == null ? "n/a" : `${ethers.formatUnits(v, "gwei")} gwei`);
const pol = (v) => `${ethers.formatEther(v)} POL`;

/** Used by deploy-amoy.js: throws a clear error when the deployer cannot afford the deployment. */
async function assertSufficientBalance(provider, deployerAddress) {
  const [balance, feeData] = await Promise.all([provider.getBalance(deployerAddress), provider.getFeeData()]);
  const estimate = await estimateTotalGas(provider, deployerAddress);
  const cost = computeCost(estimate.gas.total, feeData);
  console.log(
    `Balance ${pol(balance)}; estimated cost ${pol(cost.worst)} worst case / ${pol(cost.typical)} typical ` +
      `(required with ${SAFETY_MARGIN_PERCENT}% margin: ${pol(cost.required)}; ${estimate.gas.total} gas, ${estimate.source}).`,
  );
  if (balance < cost.required) {
    const missing = Number(ethers.formatEther(cost.required - balance)).toFixed(3);
    throw new Error(
      `Insufficient POL: ${deployerAddress} has ${pol(balance)} but needs about ${pol(cost.required)}. ` +
        `Add at least ${missing} POL from the Amoy faucet and retry. No transaction was sent.`,
    );
  }
}

module.exports = {
  MINT_PRICE,
  MEASURED_GAS,
  SAFETY_MARGIN_PERCENT,
  PLACEHOLDER_TOKEN,
  estimateTotalGas,
  computeCost,
  assertSufficientBalance,
  gwei,
  pol,
  initialStudentCount,
};
