const assert = require("node:assert/strict");
const { ethers } = require("hardhat");
const { E18, DAY, deployCore, expectRevert, findEvent, increaseTime, latestTimestamp } = require("./helpers");

describe("PortunusCoin", () => {
  let ctx, ptc, owner, alice, bob, stranger;

  beforeEach(async () => {
    ctx = await deployCore();
    ({ ptc, owner, alice, bob, stranger } = ctx);
  });

  describe("initial state", () => {
    it("has name, symbol, 18 decimals and the deployer as owner", async () => {
      assert.equal(await ptc.name(), "PortunusCOIN");
      assert.equal(await ptc.symbol(), "PTC");
      assert.equal(await ptc.decimals(), 18n);
      assert.equal(await ptc.owner(), owner.address);
    });

    it("mints a fixed 1,000,000 PTC supply: 500k to deployer, 500k held by the contract", async () => {
      const addr = await ptc.getAddress();
      assert.equal(await ptc.totalSupply(), 1_000_000n * E18);
      assert.equal(await ptc.INITIAL_SUPPLY(), 1_000_000n * E18);
      assert.equal(await ptc.balanceOf(owner.address), 500_000n * E18);
      assert.equal(await ptc.balanceOf(addr), 500_000n * E18);
      assert.equal(await ptc.PROGRAM_RESERVE(), 500_000n * E18);
    });

    it("splits the contract balance into independent 250k faucet and merit reserves", async () => {
      assert.equal(await ptc.faucetReserve(), 250_000n * E18);
      assert.equal(await ptc.meritReserve(), 250_000n * E18);
      assert.equal(await ptc.faucetReserveAmount(), 250_000n * E18);
      assert.equal(await ptc.meritReserveAmount(), 250_000n * E18);
      assert.equal(await ptc.INITIAL_FAUCET_RESERVE(), 250_000n * E18);
      assert.equal(await ptc.INITIAL_MERIT_RESERVE(), 250_000n * E18);
    });

    it("has default faucet settings of 100 PTC and 24h", async () => {
      assert.equal(await ptc.faucetAmount(), 100n * E18);
      assert.equal(await ptc.faucetCooldown(), BigInt(DAY));
    });

    it("exposes no public mint function", async () => {
      assert.equal(ptc.interface.getFunction("mint"), null);
    });
  });

  describe("faucet", () => {
    it("rejects an unverified wallet with StudentNotVerified", async () => {
      await expectRevert(() => ptc.connect(alice).claimFaucet(), ptc, "StudentNotVerified", [alice.address]);
    });

    it("pays faucetAmount to a verified student, updates the reserve and emits FaucetClaimed", async () => {
      await (await ptc.setStudentVerification(alice.address, true)).wait();
      const receipt = await (await ptc.connect(alice).claimFaucet()).wait();
      assert.equal(await ptc.balanceOf(alice.address), 100n * E18);
      assert.equal(await ptc.faucetReserve(), 249_900n * E18);
      assert.equal(await ptc.meritReserve(), 250_000n * E18, "faucet must not touch the merit reserve");
      const ev = await findEvent(receipt, ptc, "FaucetClaimed");
      assert.ok(ev, "FaucetClaimed not emitted");
      assert.equal(ev.args.claimer, alice.address);
      assert.equal(ev.args.amount, 100n * E18);
    });

    it("enforces the cooldown and reports FaucetCooldownActive(nextClaimAt)", async () => {
      await (await ptc.setStudentVerification(alice.address, true)).wait();
      await (await ptc.connect(alice).claimFaucet()).wait();
      const next = await ptc.nextClaimTime(alice.address);
      await expectRevert(() => ptc.connect(alice).claimFaucet({ gasLimit: 200_000n }), ptc, "FaucetCooldownActive", [next]);
      await increaseTime(DAY - 10);
      await expectRevert(() => ptc.connect(alice).claimFaucet({ gasLimit: 200_000n }), ptc, "FaucetCooldownActive");
    });

    it("allows another claim once the cooldown has elapsed", async () => {
      await (await ptc.setStudentVerification(alice.address, true)).wait();
      await (await ptc.connect(alice).claimFaucet()).wait();
      await increaseTime(DAY + 1);
      await (await ptc.connect(alice).claimFaucet({ gasLimit: 200_000n })).wait();
      assert.equal(await ptc.balanceOf(alice.address), 200n * E18);
      assert.equal(await ptc.faucetReserve(), 249_800n * E18);
    });

    it("nextClaimTime is lastClaimAt + cooldown", async () => {
      assert.equal(await ptc.nextClaimTime(alice.address), BigInt(DAY), "never claimed: 0 + cooldown");
      await (await ptc.setStudentVerification(alice.address, true)).wait();
      await (await ptc.connect(alice).claimFaucet()).wait();
      const claimedAt = await ptc.lastClaimAt(alice.address);
      assert.equal(claimedAt, BigInt(await latestTimestamp()));
      assert.equal(await ptc.nextClaimTime(alice.address), claimedAt + BigInt(DAY));
    });

    it("reverts with InsufficientReserve when the faucet budget is exhausted, leaving merit funds intact", async () => {
      await (await ptc.setFaucetSettings(10_000n * E18, 60)).wait();
      // 25 claims of 10,000 PTC drain the 250,000 PTC faucet budget exactly.
      const claimers = [];
      for (let i = 0; i < 26; i++) {
        const w = ethers.Wallet.createRandom().connect(ethers.provider);
        await ethers.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]);
        await (await ptc.setStudentVerification(w.address, true)).wait();
        claimers.push(w);
      }
      for (let i = 0; i < 25; i++) await (await ptc.connect(claimers[i]).claimFaucet()).wait();
      assert.equal(await ptc.faucetReserve(), 0n);
      assert.equal(await ptc.meritReserve(), 250_000n * E18);
      await expectRevert(() => ptc.connect(claimers[25]).claimFaucet({ gasLimit: 200_000n }), ptc, "InsufficientReserve", [0n, 10_000n * E18]);
    });
  });

  describe("setFaucetSettings", () => {
    it("updates amount and cooldown and emits FaucetSettingsUpdated", async () => {
      const receipt = await (await ptc.setFaucetSettings(5n * E18, 3600)).wait();
      assert.equal(await ptc.faucetAmount(), 5n * E18);
      assert.equal(await ptc.faucetCooldown(), 3600n);
      const ev = await findEvent(receipt, ptc, "FaucetSettingsUpdated");
      assert.deepEqual([ev.args.amount, ev.args.cooldown], [5n * E18, 3600n]);
    });

    it("accepts the boundary values", async () => {
      await (await ptc.setFaucetSettings(10_000n * E18, 30 * DAY)).wait();
      await (await ptc.setFaucetSettings(0, 60)).wait();
      assert.equal(await ptc.faucetAmount(), 0n);
      assert.equal(await ptc.faucetCooldown(), 60n);
    });

    it("rejects amount above 10,000 PTC", async () => {
      await expectRevert(() => ptc.setFaucetSettings(10_000n * E18 + 1n, DAY), ptc, "InvalidFaucetSettings");
    });

    it("rejects cooldown below 1 minute or above 30 days", async () => {
      await expectRevert(() => ptc.setFaucetSettings(E18, 59), ptc, "InvalidFaucetSettings");
      await expectRevert(() => ptc.setFaucetSettings(E18, 30 * DAY + 1), ptc, "InvalidFaucetSettings");
    });

    it("is owner only", async () => {
      await expectRevert(() => ptc.connect(stranger).setFaucetSettings(E18, DAY), ptc, "OwnableUnauthorizedAccount", [stranger.address]);
    });
  });

  describe("setStudentVerification", () => {
    it("verifies, emits StudentVerificationUpdated and can revoke", async () => {
      const receipt = await (await ptc.setStudentVerification(alice.address, true)).wait();
      assert.equal(await ptc.isVerifiedStudent(alice.address), true);
      const ev = await findEvent(receipt, ptc, "StudentVerificationUpdated");
      assert.deepEqual([ev.args.student, ev.args.verified], [alice.address, true]);

      const revoke = await (await ptc.setStudentVerification(alice.address, false)).wait();
      assert.equal(await ptc.isVerifiedStudent(alice.address), false);
      assert.equal((await findEvent(revoke, ptc, "StudentVerificationUpdated")).args.verified, false);
      await expectRevert(() => ptc.connect(alice).claimFaucet(), ptc, "StudentNotVerified");
    });

    it("rejects the zero address with ERC20InvalidReceiver", async () => {
      await expectRevert(() => ptc.setStudentVerification(ethers.ZeroAddress, true), ptc, "ERC20InvalidReceiver", [ethers.ZeroAddress]);
    });

    it("is owner only", async () => {
      await expectRevert(() => ptc.connect(stranger).setStudentVerification(alice.address, true), ptc, "OwnableUnauthorizedAccount");
    });
  });

  describe("rewardStudent", () => {
    beforeEach(async () => {
      await (await ptc.setStudentVerification(bob.address, true)).wait();
    });

    it("pays from the merit reserve and emits StudentRewarded with the reason", async () => {
      const receipt = await (await ptc.rewardStudent(bob.address, 25n * E18, "Top grade - Blockchain midterm")).wait();
      assert.equal(await ptc.balanceOf(bob.address), 25n * E18);
      assert.equal(await ptc.meritReserve(), 249_975n * E18);
      assert.equal(await ptc.faucetReserve(), 250_000n * E18, "merit reward must not touch the faucet reserve");
      const ev = await findEvent(receipt, ptc, "StudentRewarded");
      assert.deepEqual([ev.args.student, ev.args.amount, ev.args.reason], [bob.address, 25n * E18, "Top grade - Blockchain midterm"]);
    });

    it("is owner only", async () => {
      await expectRevert(() => ptc.connect(stranger).rewardStudent(bob.address, E18, "x"), ptc, "OwnableUnauthorizedAccount", [stranger.address]);
      await expectRevert(() => ptc.connect(bob).rewardStudent(bob.address, E18, "self reward"), ptc, "OwnableUnauthorizedAccount");
    });

    it("rejects unverified recipients", async () => {
      await expectRevert(() => ptc.rewardStudent(alice.address, E18, "x"), ptc, "StudentNotVerified", [alice.address]);
    });

    it("rejects a zero amount or an empty reason with InvalidReward", async () => {
      await expectRevert(() => ptc.rewardStudent(bob.address, 0, "reason"), ptc, "InvalidReward");
      await expectRevert(() => ptc.rewardStudent(bob.address, E18, ""), ptc, "InvalidReward");
    });

    it("rejects rewards above the merit reserve with InsufficientReserve(available, requested)", async () => {
      await expectRevert(
        () => ptc.rewardStudent(bob.address, 250_000n * E18 + 1n, "too much"),
        ptc,
        "InsufficientReserve",
        [250_000n * E18, 250_000n * E18 + 1n],
      );
      await (await ptc.rewardStudent(bob.address, 250_000n * E18, "drain")).wait();
      assert.equal(await ptc.meritReserve(), 0n);
      assert.equal(await ptc.faucetReserve(), 250_000n * E18);
    });
  });

  describe("allocateReserves", () => {
    it("reverts when nothing unallocated is available", async () => {
      await expectRevert(() => ptc.allocateReserves(1n, 0n), ptc, "InsufficientReserve", [0n, 1n]);
    });

    it("allocates tokens deliberately sent to the contract and emits ReservesAllocated", async () => {
      await (await ptc.transfer(await ptc.getAddress(), 1000n * E18)).wait();
      const receipt = await (await ptc.allocateReserves(600n * E18, 400n * E18)).wait();
      assert.equal(await ptc.faucetReserve(), 250_600n * E18);
      assert.equal(await ptc.meritReserve(), 250_400n * E18);
      const ev = await findEvent(receipt, ptc, "ReservesAllocated");
      assert.deepEqual([ev.args.faucetAmount, ev.args.meritAmount], [600n * E18, 400n * E18]);
    });

    it("cannot allocate more than the unallocated balance", async () => {
      await (await ptc.transfer(await ptc.getAddress(), 1000n * E18)).wait();
      await expectRevert(
        () => ptc.allocateReserves(600n * E18, 401n * E18),
        ptc,
        "InsufficientReserve",
        [1000n * E18, 1001n * E18],
      );
      await (await ptc.allocateReserves(1000n * E18, 0n)).wait();
      await expectRevert(() => ptc.allocateReserves(0n, 1n), ptc, "InsufficientReserve", [0n, 1n]);
    });

    it("is owner only", async () => {
      await expectRevert(() => ptc.connect(stranger).allocateReserves(0n, 0n), ptc, "OwnableUnauthorizedAccount");
    });
  });
});
