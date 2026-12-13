const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
require("dotenv").config();

async function main() {
  const deploymentFile = process.env.DEPLOYMENT_FILE || path.join(__dirname, "..", "deployments", "amoy.json");
  if (!fs.existsSync(deploymentFile)) throw new Error(`Deployment record not found: ${deploymentFile}`);
  const deployment = JSON.parse(fs.readFileSync(deploymentFile, "utf8"));
  const provider = new ethers.JsonRpcProvider(process.env.AMOY_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com");
  const network = await provider.getNetwork();
  if (network.chainId !== 80002n) throw new Error(`Expected Amoy chain 80002, received ${network.chainId}`);
  for (const [name, address] of Object.entries(deployment.contracts)) {
    if (!ethers.isAddress(address)) throw new Error(`${name} has an invalid address`);
    if ((await provider.getCode(address)) === "0x") throw new Error(`${name} has no deployed code at ${address}`);
  }
  console.log(`Polygon Amoy deployment is reachable: ${deployment.contracts.PortunusCoin}, ${deployment.contracts.SentientNodes}`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
