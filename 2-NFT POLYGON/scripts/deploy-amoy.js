const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");
const { assertSufficientBalance } = require("./lib/deploy-cost");

const AMOY_CHAIN_ID = 80002n;
const MINT_PRICE = ethers.parseUnits("50", 18);

function studentAddresses() {
  return (process.env.INITIAL_STUDENTS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((address) => {
      if (!ethers.isAddress(address)) throw new Error(`Invalid student address: ${address}`);
      return ethers.getAddress(address);
    });
}

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY === "0x") {
    throw new Error("Set DEPLOYER_PRIVATE_KEY in .env to a test-only Amoy wallet before deployment.");
  }
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== AMOY_CHAIN_ID) {
    throw new Error(`Refusing deployment: expected Polygon Amoy (${AMOY_CHAIN_ID}), received chain ${network.chainId}.`);
  }

  const [deployer] = await ethers.getSigners();
  const oracle = process.env.ORACLE_ADDRESS ? ethers.getAddress(process.env.ORACLE_ADDRESS) : deployer.address;
  console.log(`Deploying from ${deployer.address} on Polygon Amoy`);
  await assertSufficientBalance(ethers.provider, deployer.address);

  const PortunusCoin = await ethers.getContractFactory("PortunusCoin");
  const ptc = await PortunusCoin.deploy();
  await ptc.waitForDeployment();

  const SentientNodes = await ethers.getContractFactory("SentientNodes");
  const snode = await SentientNodes.deploy(await ptc.getAddress(), MINT_PRICE);
  await snode.waitForDeployment();
  await (await snode.setAIOracle(oracle)).wait();

  const students = studentAddresses();
  for (const student of students) await (await ptc.setStudentVerification(student, true)).wait();

  const deployment = {
    network: "polygon-amoy",
    chainId: Number(network.chainId),
    deployer: deployer.address,
    oracle,
    mintPricePTC: "50",
    contracts: {
      PortunusCoin: await ptc.getAddress(),
      SentientNodes: await snode.getAddress(),
    },
    verifiedStudents: students,
    deployedAt: new Date().toISOString(),
  };
  const output = path.join(__dirname, "..", "deployments", "amoy.json");
  fs.writeFileSync(output, JSON.stringify(deployment, null, 2) + "\n");
  console.log(JSON.stringify(deployment, null, 2));
  console.log(`Saved public deployment record to ${output}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
