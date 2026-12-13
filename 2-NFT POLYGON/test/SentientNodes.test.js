const assert = require("node:assert/strict");
const { ethers } = require("hardhat");
const {
  E18,
  PRICE,
  cidURI,
  deployCore,
  signMint,
  prepareStudent,
  mint,
  expectRevert,
  findEvent,
  latestTimestamp,
} = require("./helpers");

describe("SentientNodes", () => {
  let ctx, ptc, snode, owner, alice, bob, carol, oracle, stranger, snodeAddr, ptcAddr;

  beforeEach(async () => {
    ctx = await deployCore();
    ({ ptc, snode, owner, alice, bob, carol, oracle, stranger } = ctx);
    snodeAddr = await snode.getAddress();
    ptcAddr = await ptc.getAddress();
  });

  describe("URI helper", () => {
    it("generates distinct, valid 66-char CIDv1-raw-style URIs", () => {
      const a = cidURI("a");
      assert.match(a, /^ipfs:\/\/b[a-z2-7]{58}$/);
      assert.equal(a.length, 66);
      assert.equal(cidURI("a"), a, "deterministic");
      assert.notEqual(cidURI("b"), a);
    });
  });

  describe("constructor", () => {
    let factory;
    beforeEach(async () => {
      factory = await ethers.getContractFactory("SentientNodes");
    });

    it("rejects a zero payment token address", async () => {
      await expectRevert(() => factory.deploy(ethers.ZeroAddress, PRICE), snode, "ZeroAddress");
    });

    it("rejects a zero mint price", async () => {
      await expectRevert(() => factory.deploy(ptcAddr, 0n), snode, "InvalidMintPrice");
    });

    it("rejects a mint price above MAX_MINT_PRICE and accepts exactly MAX_MINT_PRICE", async () => {
      const max = await snode.MAX_MINT_PRICE();
      assert.equal(max, 10_000n * E18);
      await expectRevert(() => factory.deploy(ptcAddr, max + 1n), snode, "InvalidMintPrice");
      const ok = await factory.deploy(ptcAddr, max);
      await ok.waitForDeployment();
      assert.equal(await ok.mintPrice(), max);
    });

    it("sets the documented defaults", async () => {
      const fresh = await factory.deploy(ptcAddr, PRICE);
      await fresh.waitForDeployment();
      assert.equal(await fresh.name(), "SentientNodes");
      assert.equal(await fresh.symbol(), "SNODE");
      assert.equal(await fresh.owner(), owner.address);
      assert.equal(await fresh.treasury(), owner.address);
      assert.equal(await fresh.aiOracle(), owner.address);
      assert.equal(await fresh.paymentToken(), ptcAddr);
      assert.equal(await fresh.studentRegistry(), ptcAddr);
      assert.equal(await fresh.mintPrice(), PRICE);
      assert.equal(await fresh.totalMinted(), 0n);
    });

    it("MAX_SUPPLY is a constant 1000 and MAX_EVOLUTION_LEVEL is 3", async () => {
      assert.equal(await snode.MAX_SUPPLY(), 1000n);
      assert.equal(await snode.MAX_EVOLUTION_LEVEL(), 3n);
      assert.equal(snode.interface.getFunction("setMaxSupply"), null);
    });
  });

  describe("mintWithSignature - happy path", () => {
    it("mints with a valid oracle signature, pulls 50 PTC to the treasury and records state", async () => {
      await prepareStudent(ctx, alice);
      const treasury = carol.address;
      await (await snode.setTreasury(treasury)).wait();
      const uri = cidURI("first");
      const { deadline, signature } = await signMint(ctx, alice, uri);

      const aliceBefore = await ptc.balanceOf(alice.address);
      const treasuryBefore = await ptc.balanceOf(treasury);
      const receipt = await (await snode.connect(alice).mintWithSignature(uri, deadline, signature)).wait();

      assert.equal(await ptc.balanceOf(alice.address), aliceBefore - PRICE);
      assert.equal(await ptc.balanceOf(treasury), treasuryBefore + PRICE);
      assert.equal(await snode.ownerOf(1n), alice.address);
      assert.equal(await snode.tokenURI(1n), uri);
      assert.equal(await snode.nodeLevel(1n), 1n);
      assert.equal(await snode.nonces(alice.address), 1n);
      assert.equal(await snode.totalMinted(), 1n);
      assert.equal(await snode.balanceOf(alice.address), 1n);
      assert.equal(await snode.metadataUsed(ethers.keccak256(ethers.toUtf8Bytes(uri))), true);

      const ev = await findEvent(receipt, snode, "NodeMinted");
      assert.ok(ev, "NodeMinted not emitted");
      assert.deepEqual(
        [ev.args.minter, ev.args.tokenId, ev.args.metadataURI, ev.args.pricePaid],
        [alice.address, 1n, uri, PRICE],
      );
    });

    it("pays the deployer by default (treasury defaults to the deployer)", async () => {
      await prepareStudent(ctx, alice);
      const before = await ptc.balanceOf(owner.address);
      await (await mint(ctx, alice, cidURI("default-treasury"))).wait();
      assert.equal(await ptc.balanceOf(owner.address), before + PRICE);
    });

    it("assigns sequential token ids and uses the next nonce for a second mint", async () => {
      await prepareStudent(ctx, alice, { approve: 2n * PRICE });
      await prepareStudent(ctx, bob);
      await (await mint(ctx, alice, cidURI("one"))).wait();
      await (await mint(ctx, bob, cidURI("two"))).wait();
      await (await mint(ctx, alice, cidURI("three"))).wait();
      assert.equal(await snode.ownerOf(1n), alice.address);
      assert.equal(await snode.ownerOf(2n), bob.address);
      assert.equal(await snode.ownerOf(3n), alice.address);
      assert.equal(await snode.nonces(alice.address), 2n);
      assert.equal(await snode.nonces(bob.address), 1n);
      assert.equal(await snode.totalMinted(), 3n);
    });

    it("charges the updated price after setMintPrice", async () => {
      await (await snode.setMintPrice(10n * E18)).wait();
      await prepareStudent(ctx, alice, { approve: 10n * E18 });
      const before = await ptc.balanceOf(alice.address);
      await (await mint(ctx, alice, cidURI("cheap"))).wait();
      assert.equal(before - (await ptc.balanceOf(alice.address)), 10n * E18);
    });
  });

  describe("mintWithSignature - reverts", () => {
    beforeEach(async () => {
      await prepareStudent(ctx, alice);
    });

    it("rejects an unverified student", async () => {
      await prepareStudent(ctx, bob, { verify: false });
      await expectRevert(() => mint(ctx, bob, cidURI("unverified")), snode, "StudentNotVerified", [bob.address]);
    });

    it("rejects invalid metadata URIs", async () => {
      const valid = cidURI("shape");
      const body = valid.slice(8); // 58 chars after "ipfs://b"
      const cases = {
        "too short (ipfs://x)": "ipfs://x",
        "empty": "",
        "65 chars": valid.slice(0, 65),
        "67 chars": valid + "a",
        "wrong scheme": "ipns://b" + body,
        "http scheme": "http://b" + body,
        "wrong multibase prefix": "ipfs://z" + body,
        "uppercase prefix": "ipfs://B" + body,
        "uppercase body char": "ipfs://b" + body.slice(0, 10) + "A" + body.slice(11),
        "digit 0 in body": "ipfs://b" + body.slice(0, 10) + "0" + body.slice(11),
        "digit 1 in body": "ipfs://b" + body.slice(0, 10) + "1" + body.slice(11),
        "digit 8 in body": "ipfs://b" + body.slice(0, 10) + "8" + body.slice(11),
        "symbol in body": "ipfs://b" + body.slice(0, 10) + "-" + body.slice(11),
        "no scheme": "b" + body + "aaaaaaa",
      };
      for (const [label, uri] of Object.entries(cases)) {
        try {
          await expectRevert(
            () => snode.connect(alice).mintWithSignature(uri, 9_999_999_999n, "0x"),
            snode,
            "InvalidMetadataURI",
          );
        } catch (e) {
          e.message = `[${label}] ${e.message}`;
          throw e;
        }
      }
    });

    it("rejects an expired deadline with SignatureExpired(deadline)", async () => {
      const uri = cidURI("expired");
      const deadline = (await latestTimestamp()) - 1;
      const { signature } = await signMint(ctx, alice, uri, { deadline });
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(uri, deadline, signature),
        snode,
        "SignatureExpired",
        [BigInt(deadline)],
      );
    });

    it("rejects a signature from an account that is not the oracle", async () => {
      const uri = cidURI("wrong-signer");
      const { deadline, signature } = await signMint(ctx, alice, uri, { signer: stranger });
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, deadline, signature), snode, "InvalidSignature");
    });

    it("rejects a signature produced for another student", async () => {
      await prepareStudent(ctx, bob);
      const uri = cidURI("bound");
      const { deadline, signature } = await signMint(ctx, alice, uri);
      await expectRevert(() => snode.connect(bob).mintWithSignature(uri, deadline, signature), snode, "InvalidSignature");
    });

    it("rejects a signature when the URI or deadline was tampered with", async () => {
      const uri = cidURI("tamper");
      const { deadline, signature } = await signMint(ctx, alice, uri);
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(cidURI("other"), deadline, signature),
        snode,
        "InvalidSignature",
      );
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(uri, deadline + 1, signature),
        snode,
        "InvalidSignature",
      );
    });

    it("rejects a signature built for a different chain id or contract", async () => {
      const uri = cidURI("domain");
      const deadline = (await latestTimestamp()) + 3600;
      const types = {
        MintBadge: [
          { name: "student", type: "address" },
          { name: "metadataURIHash", type: "bytes32" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      };
      const message = {
        student: alice.address,
        metadataURIHash: ethers.keccak256(ethers.toUtf8Bytes(uri)),
        nonce: 0n,
        deadline,
      };
      const badChain = await oracle.signTypedData(
        { name: "SentientNodes", version: "1", chainId: ctx.chainId + 1n, verifyingContract: snodeAddr },
        types,
        message,
      );
      const badContract = await oracle.signTypedData(
        { name: "SentientNodes", version: "1", chainId: ctx.chainId, verifyingContract: ptcAddr },
        types,
        message,
      );
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, deadline, badChain), snode, "InvalidSignature");
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, deadline, badContract), snode, "InvalidSignature");
    });

    it("rejects a malformed signature with ECDSAInvalidSignatureLength", async () => {
      const uri = cidURI("garbage");
      const deadline = (await latestTimestamp()) + 3600;
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(uri, deadline, "0x1234"),
        snode,
        "ECDSAInvalidSignatureLength",
        [2n],
      );
    });

    it("blocks a replay of the same signature", async () => {
      await prepareStudent(ctx, alice, { approve: 2n * PRICE });
      const uri = cidURI("replay");
      const { deadline, signature } = await signMint(ctx, alice, uri);
      await (await snode.connect(alice).mintWithSignature(uri, deadline, signature)).wait();
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(uri, deadline, signature),
        snode,
        "MetadataAlreadyUsed",
      );
      assert.equal(await snode.totalMinted(), 1n);
    });

    it("invalidates other signatures issued for the same nonce once one is consumed", async () => {
      await prepareStudent(ctx, alice, { approve: 2n * PRICE });
      const first = cidURI("nonce-a");
      const second = cidURI("nonce-b");
      const sigA = await signMint(ctx, alice, first); // nonce 0
      const sigB = await signMint(ctx, alice, second); // nonce 0 as well
      await (await snode.connect(alice).mintWithSignature(first, sigA.deadline, sigA.signature)).wait();
      assert.equal(await snode.nonces(alice.address), 1n);
      await expectRevert(
        () => snode.connect(alice).mintWithSignature(second, sigB.deadline, sigB.signature),
        snode,
        "InvalidSignature",
      );
      // A freshly signed authorization with the new nonce works.
      await (await mint(ctx, alice, second)).wait();
      assert.equal(await snode.totalMinted(), 2n);
    });

    it("rejects metadata already used by another student", async () => {
      await prepareStudent(ctx, bob);
      const uri = cidURI("shared");
      await (await mint(ctx, alice, uri)).wait();
      const { deadline, signature } = await signMint(ctx, bob, uri);
      await expectRevert(() => snode.connect(bob).mintWithSignature(uri, deadline, signature), snode, "MetadataAlreadyUsed");
    });

    it("rejects the mint without an approval (ERC20InsufficientAllowance) and does not consume the nonce", async () => {
      await prepareStudent(ctx, bob, { approve: 0n });
      const uri = cidURI("no-approve");
      await expectRevert(
        () => mint(ctx, bob, uri),
        [snode, ptc],
        "ERC20InsufficientAllowance",
        [snodeAddr, 0n, PRICE],
      );
      assert.equal(await snode.nonces(bob.address), 0n);
      assert.equal(await snode.totalMinted(), 0n);
    });

    it("rejects the mint when the student cannot pay (ERC20InsufficientBalance)", async () => {
      await prepareStudent(ctx, bob, { fund: 10n * E18 });
      await expectRevert(() => mint(ctx, bob, cidURI("poor")), [snode, ptc], "ERC20InsufficientBalance");
    });
  });

  describe("soulbound", () => {
    beforeEach(async () => {
      await prepareStudent(ctx, alice);
      await (await mint(ctx, alice, cidURI("soul"))).wait();
    });

    it("blocks transferFrom and safeTransferFrom, even by the token owner", async () => {
      await expectRevert(() => snode.connect(alice).transferFrom(alice.address, bob.address, 1n), snode, "SoulboundToken");
      await expectRevert(
        () => snode.connect(alice)["safeTransferFrom(address,address,uint256)"](alice.address, bob.address, 1n),
        snode,
        "SoulboundToken",
      );
      assert.equal(await snode.ownerOf(1n), alice.address);
    });

    it("blocks transfers by an approved operator", async () => {
      await (await snode.connect(alice).approve(bob.address, 1n)).wait();
      await expectRevert(() => snode.connect(bob).transferFrom(alice.address, bob.address, 1n), snode, "SoulboundToken");
    });
  });

  describe("evolveNode", () => {
    beforeEach(async () => {
      await prepareStudent(ctx, alice);
      await (await mint(ctx, alice, cidURI("evolve-0"))).wait();
    });

    it("lets the oracle evolve a node and emits NodeEvolved + MetadataUpdate", async () => {
      const uri = cidURI("evolve-1");
      const receipt = await (await snode.connect(oracle).evolveNode(1n, uri)).wait();
      assert.equal(await snode.nodeLevel(1n), 2n);
      assert.equal(await snode.tokenURI(1n), uri);
      const ev = await findEvent(receipt, snode, "NodeEvolved");
      assert.deepEqual([ev.args.tokenId, ev.args.newMetadataURI], [1n, uri]);
      const meta = await findEvent(receipt, snode, "MetadataUpdate");
      assert.equal(meta.args._tokenId, 1n);
    });

    it("lets the owner evolve a node up to MAX_EVOLUTION_LEVEL, then reverts", async () => {
      await (await snode.evolveNode(1n, cidURI("evolve-1"))).wait();
      assert.equal(await snode.nodeLevel(1n), 2n);
      await (await snode.evolveNode(1n, cidURI("evolve-2"))).wait();
      assert.equal(await snode.nodeLevel(1n), 3n);
      assert.equal(await snode.tokenURI(1n), cidURI("evolve-2"));
      await expectRevert(() => snode.evolveNode(1n, cidURI("evolve-3")), snode, "MaximumEvolutionReached", [1n]);
      await expectRevert(() => snode.connect(oracle).evolveNode(1n, cidURI("evolve-3")), snode, "MaximumEvolutionReached", [1n]);
      assert.equal(await snode.nodeLevel(1n), 3n);
    });

    it("combines oracle and owner evolutions toward the cap", async () => {
      await (await snode.connect(oracle).evolveNode(1n, cidURI("evolve-1"))).wait();
      await (await snode.evolveNode(1n, cidURI("evolve-2"))).wait();
      assert.equal(await snode.nodeLevel(1n), 3n);
      await expectRevert(() => snode.connect(oracle).evolveNode(1n, cidURI("evolve-3")), snode, "MaximumEvolutionReached");
    });

    it("rejects any other account, including the node holder, with NotAuthorized", async () => {
      await expectRevert(() => snode.connect(stranger).evolveNode(1n, cidURI("evolve-x")), snode, "NotAuthorized");
      await expectRevert(() => snode.connect(alice).evolveNode(1n, cidURI("evolve-x")), snode, "NotAuthorized");
      assert.equal(await snode.nodeLevel(1n), 1n);
    });

    it("rejects a nonexistent token and an invalid URI", async () => {
      await expectRevert(() => snode.evolveNode(999n, cidURI("evolve-x")), snode, "ERC721NonexistentToken", [999n]);
      await expectRevert(() => snode.evolveNode(1n, "ipfs://x"), snode, "InvalidMetadataURI");
      await expectRevert(() => snode.evolveNode(1n, cidURI("evolve-x").toUpperCase()), snode, "InvalidMetadataURI");
    });
  });

  describe("admin functions", () => {
    it("setMintPrice: guards, bounds, event, onlyOwner", async () => {
      await expectRevert(() => snode.setMintPrice(0n), snode, "InvalidMintPrice");
      await expectRevert(() => snode.setMintPrice(10_000n * E18 + 1n), snode, "InvalidMintPrice");
      await expectRevert(() => snode.connect(stranger).setMintPrice(E18), snode, "OwnableUnauthorizedAccount", [stranger.address]);
      const receipt = await (await snode.setMintPrice(10_000n * E18)).wait();
      assert.equal(await snode.mintPrice(), 10_000n * E18);
      assert.equal((await findEvent(receipt, snode, "MintPriceUpdated")).args.newPrice, 10_000n * E18);
      await (await snode.setMintPrice(1n)).wait();
      assert.equal(await snode.mintPrice(), 1n);
    });

    it("setTreasury: guards, event, onlyOwner", async () => {
      await expectRevert(() => snode.setTreasury(ethers.ZeroAddress), snode, "ZeroAddress");
      await expectRevert(() => snode.connect(stranger).setTreasury(stranger.address), snode, "OwnableUnauthorizedAccount");
      const receipt = await (await snode.setTreasury(bob.address)).wait();
      assert.equal(await snode.treasury(), bob.address);
      assert.equal((await findEvent(receipt, snode, "TreasuryUpdated")).args.newTreasury, bob.address);
    });

    it("setAIOracle: event and onlyOwner", async () => {
      await expectRevert(() => snode.connect(stranger).setAIOracle(stranger.address), snode, "OwnableUnauthorizedAccount");
      const receipt = await (await snode.setAIOracle(bob.address)).wait();
      assert.equal(await snode.aiOracle(), bob.address);
      assert.equal((await findEvent(receipt, snode, "AIOracleUpdated")).args.newOracle, bob.address);
    });

    it("rotating the oracle invalidates signatures from the previous oracle", async () => {
      await prepareStudent(ctx, alice);
      const uri = cidURI("rotate");
      const { deadline, signature } = await signMint(ctx, alice, uri);
      await (await snode.setAIOracle(carol.address)).wait();
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, deadline, signature), snode, "InvalidSignature");
      const fresh = await signMint(ctx, alice, uri, { signer: carol });
      await (await snode.connect(alice).mintWithSignature(uri, fresh.deadline, fresh.signature)).wait();
      assert.equal(await snode.ownerOf(1n), alice.address);
    });

    it("setAIOracle(0) disables oracle signatures but the owner can still evolve nodes", async () => {
      await prepareStudent(ctx, alice, { approve: 2n * PRICE });
      await (await mint(ctx, alice, cidURI("pre-disable"))).wait();

      const receipt = await (await snode.setAIOracle(ethers.ZeroAddress)).wait();
      assert.equal(await snode.aiOracle(), ethers.ZeroAddress);
      assert.equal((await findEvent(receipt, snode, "AIOracleUpdated")).args.newOracle, ethers.ZeroAddress);

      const uri = cidURI("post-disable");
      const old = await signMint(ctx, alice, uri); // from the former oracle
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, old.deadline, old.signature), snode, "InvalidSignature");
      const byOwner = await signMint(ctx, alice, uri, { signer: owner });
      await expectRevert(() => snode.connect(alice).mintWithSignature(uri, byOwner.deadline, byOwner.signature), snode, "InvalidSignature");

      await expectRevert(() => snode.connect(oracle).evolveNode(1n, cidURI("evolve-1")), snode, "NotAuthorized");
      await (await snode.evolveNode(1n, cidURI("evolve-1"))).wait();
      assert.equal(await snode.nodeLevel(1n), 2n);
    });
  });

  describe("supportsInterface", () => {
    it("supports ERC-165, ERC-721, ERC-721 Metadata and ERC-4906, but not random ids", async () => {
      assert.equal(await snode.supportsInterface("0x01ffc9a7"), true); // ERC-165
      assert.equal(await snode.supportsInterface("0x80ac58cd"), true); // ERC-721
      assert.equal(await snode.supportsInterface("0x5b5e139f"), true); // ERC-721 Metadata
      assert.equal(await snode.supportsInterface("0x49064906"), true); // ERC-4906
      assert.equal(await snode.supportsInterface("0xffffffff"), false);
      assert.equal(await snode.supportsInterface("0x12345678"), false);
    });
  });

  describe("views", () => {
    it("tokenURI reverts for a nonexistent token", async () => {
      await expectRevert(() => snode.tokenURI(1n), snode, "ERC721NonexistentToken", [1n]);
    });
  });
});
