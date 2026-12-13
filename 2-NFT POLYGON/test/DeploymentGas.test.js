const assert = require("node:assert/strict");
const { ethers } = require("hardhat");
const { PRICE } = require("./helpers");

// Deploys exactly as scripts/deploy-amoy.js does and prints gasUsed per transaction.
// The numbers feed MEASURED_GAS in scripts/lib/deploy-cost.js.
describe("Deployment gas (mirrors scripts/deploy-amoy.js)", () => {
  it("measures gasUsed for each deployment transaction", async () => {
    const [deployer, oracle, student] = await ethers.getSigners();
    const rows = [];
    const record = (label, receipt) => {
      assert.equal(receipt.status, 1);
      assert.ok(receipt.gasUsed > 0n);
      rows.push([label, receipt.gasUsed]);
    };

    const ptc = await (await ethers.getContractFactory("PortunusCoin")).deploy();
    await ptc.waitForDeployment();
    record("PortunusCoin deploy", await ptc.deploymentTransaction().wait());

    const snode = await (await ethers.getContractFactory("SentientNodes")).deploy(await ptc.getAddress(), PRICE);
    await snode.waitForDeployment();
    record("SentientNodes deploy", await snode.deploymentTransaction().wait());

    record("setAIOracle", await (await snode.setAIOracle(oracle.address)).wait());
    record("setStudentVerification", await (await ptc.setStudentVerification(student.address, true)).wait());

    const total = rows.reduce((sum, [, gas]) => sum + gas, 0n);
    const width = Math.max(...rows.map(([label]) => label.length), "TOTAL (1 student)".length);
    console.log("\n      " + "tx".padEnd(width) + "  gasUsed");
    for (const [label, gas] of rows) console.log("      " + label.padEnd(width) + "  " + gas.toLocaleString("en-US").padStart(9));
    console.log("      " + "TOTAL (1 student)".padEnd(width) + "  " + total.toLocaleString("en-US").padStart(9) + "\n");
    assert.equal(deployer.address, await ptc.owner());
  });
});
