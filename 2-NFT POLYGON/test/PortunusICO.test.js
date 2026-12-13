const assert = require("node:assert/strict");
const { ethers } = require("hardhat");
const { E18, deployCore, expectRevert, findEvent } = require("./helpers");

describe("PortunusICO", () => {
  const RATE = 1_000n; // 1 POL/ETH => 1,000 PTC
  const HARD_CAP = 10n * E18; // 10 POL/ETH max raise
  const INVENTORY = 20_000n * E18; // Enough for full 10k PTC cap + buffer

  let ptc, ico, owner, alice, bob, stranger;

  beforeEach(async () => {
    const ctx = await deployCore();
    ({ ptc, owner, alice, bob, stranger } = ctx);
    ico = await (await ethers.getContractFactory("PortunusICO")).deploy(
      await ptc.getAddress(),
      RATE,
      HARD_CAP,
    );
    await ico.waitForDeployment();
    await (await ptc.transfer(await ico.getAddress(), INVENTORY)).wait();
  });

  it("initializes token, rate, hardCap, and funded inventory", async () => {
    assert.equal(await ico.token(), await ptc.getAddress());
    assert.equal(await ico.rate(), RATE);
    assert.equal(await ico.hardCap(), HARD_CAP);
    assert.equal(await ico.saleOpen(), true);
    assert.equal(await ico.availableTokens(), INVENTORY);
  });

  it("allows buyers to purchase PTC tokens and emits TokensPurchased", async () => {
    const payAmount = 2n * E18;
    const expectedTokens = payAmount * RATE;

    const receipt = await (await ico.connect(alice).buyTokens({ value: payAmount })).wait();
    assert.equal(await ptc.balanceOf(alice.address), expectedTokens);
    assert.equal(await ico.totalRaised(), payAmount);
    assert.equal(await ico.totalTokensSold(), expectedTokens);
    assert.equal(await ico.remainingCap(), HARD_CAP - payAmount);

    const ev = await findEvent(receipt, ico, "TokensPurchased");
    assert.ok(ev, "TokensPurchased event missing");
    assert.equal(ev.args.buyer, alice.address);
    assert.equal(ev.args.paidWei, payAmount);
    assert.equal(ev.args.tokensBought, expectedTokens);
  });

  it("rejects zero-value purchases and amounts exceeding hardCap", async () => {
    await expectRevert(() => ico.connect(alice).buyTokens({ value: 0n }), ico, "ZeroPurchaseAmount");
    await expectRevert(
      () => ico.connect(alice).buyTokens({ value: HARD_CAP + 1n }),
      ico,
      "HardCapExceeded",
      [HARD_CAP, HARD_CAP + 1n],
    );
  });

  it("rejects purchases when token inventory is insufficient", async () => {
    const smallIco = await (await ethers.getContractFactory("PortunusICO")).deploy(
      await ptc.getAddress(),
      RATE,
      HARD_CAP,
    );
    await smallIco.waitForDeployment();
    await (await ptc.transfer(await smallIco.getAddress(), 500n * E18)).wait();

    await expectRevert(
      () => smallIco.connect(alice).buyTokens({ value: 1n * E18 }),
      smallIco,
      "InsufficientTokenInventory",
      [500n * E18, 1_000n * E18],
    );
  });

  it("blocks non-owners from closing sale or withdrawing funds", async () => {
    await (await ico.connect(alice).buyTokens({ value: 1n * E18 })).wait();

    await expectRevert(() => ico.connect(stranger).closeSale(), ico, "OwnableUnauthorizedAccount");
    await expectRevert(
      () => ico.connect(stranger).withdrawFunds(stranger.address),
      ico,
      "OwnableUnauthorizedAccount",
    );
  });

  it("lets owner close sale, block further buys, and withdraw raised funds + unsold tokens", async () => {
    await (await ico.connect(bob).buyTokens({ value: 3n * E18 })).wait();

    const ownerBefore = await ethers.provider.getBalance(owner.address);
    const wReceipt = await (await ico.withdrawFunds(owner.address)).wait();
    const gasCost = wReceipt.gasUsed * wReceipt.gasPrice;
    const ownerAfter = await ethers.provider.getBalance(owner.address);
    assert.equal(ownerAfter + gasCost - ownerBefore, 3n * E18);

    // Unsold tokens cannot be withdrawn while sale is open
    await expectRevert(() => ico.withdrawUnsoldTokens(owner.address), ico, "SaleStillOpen");

    await (await ico.closeSale()).wait();
    assert.equal(await ico.saleOpen(), false);
    await expectRevert(() => ico.connect(alice).buyTokens({ value: 1n * E18 }), ico, "SaleIsClosed");

    const ownerPtcBefore = await ptc.balanceOf(owner.address);
    await (await ico.withdrawUnsoldTokens(owner.address)).wait();
    assert.equal(await ico.availableTokens(), 0n);
    assert.equal(await ptc.balanceOf(owner.address), ownerPtcBefore + (INVENTORY - 3_000n * E18));
  });
});
