const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");

const AMOY_CHAIN_ID = 80002n;

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  if (chainId !== AMOY_CHAIN_ID) {
    throw new Error(`Refusing to deploy: expected Polygon Amoy chainId 80002, got ${chainId}`);
  }

  const [deployer] = await ethers.getSigners();
  console.log("Deploying PortunusCoin + PortunusICO with:", deployer.address);

  const ptc = await (await ethers.getContractFactory("PortunusCoin")).deploy();
  await ptc.waitForDeployment();
  const ptcAddress = await ptc.getAddress();

  const rate = BigInt(process.env.ICO_RATE || "1000");
  const hardCapWei = ethers.parseEther(process.env.ICO_HARD_CAP_POL || "10");
  const icoInventory = ethers.parseUnits(process.env.ICO_TOKEN_INVENTORY || "10000", 18);

  const ico = await (await ethers.getContractFactory("PortunusICO")).deploy(
    ptcAddress,
    rate,
    hardCapWei,
  );
  await ico.waitForDeployment();
  const icoAddress = await ico.getAddress();

  const fundTx = await ptc.transfer(icoAddress, icoInventory);
  await fundTx.wait();

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "ico-amoy.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        network: "amoy",
        chainId: Number(chainId),
        deployer: deployer.address,
        portunusCoin: ptcAddress,
        portunusICO: icoAddress,
        rate: rate.toString(),
        hardCapWei: hardCapWei.toString(),
        fundedInventoryWei: icoInventory.toString(),
        deployedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log("Saved ICO deployment record to", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
