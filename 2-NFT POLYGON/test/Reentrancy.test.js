const assert = require("node:assert/strict");
const { ethers } = require("hardhat");
const { E18, cidURI, deployCore, signMint, expectRevert, latestTimestamp } = require("./helpers");

describe("Reentrancy", () => {
  it("ReentrantMinter cannot re-enter mintWithSignature from onERC721Received", async () => {
    const ctx = await deployCore();
    const { ptc, snode } = ctx;
    const attacker = await (await ethers.getContractFactory("ReentrantMinter")).deploy(
      await snode.getAddress(),
      await ptc.getAddress(),
    );
    await attacker.waitForDeployment();
    const attackerAddr = await attacker.getAddress();

    // Follow the setup described in ReentrantMinter.sol.
    await (await ptc.setStudentVerification(attackerAddr, true)).wait();
    await (await ptc.transfer(attackerAddr, 100n * E18)).wait();
    const uri = cidURI("reentry");
    const { deadline, signature } = await signMint(ctx, { address: attackerAddr }, uri);
    assert.ok(deadline > (await latestTimestamp()));

    await expectRevert(() => attacker.attack(uri, deadline, signature), [snode], "ReentrancyGuardReentrantCall");

    assert.equal(await snode.totalMinted(), 0n, "reentrant transaction must leave the collection unchanged");
    assert.equal(await snode.nonces(attackerAddr), 0n);
    assert.equal(await ptc.balanceOf(attackerAddr), 100n * E18, "no PTC is spent");
  });
});
