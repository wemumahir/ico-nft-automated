// Run with: npm test
// This suite covers the signed-mint, verified-student and independent-reserve design.
const hre = require("hardhat");
const { ethers } = require("ethers");
const artifacts = require("./build/artifacts.json");

const E18 = 10n ** 18n;
const PRICE = 50n * E18;
let passed = 0;
let failed = 0;

function ok(condition, message) {
  if (condition) { passed += 1; console.log("  PASS", message); }
  else { failed += 1; console.log("  FAIL", message); }
}

function errorName(error, interfaces = []) {
  const data = error?.data ?? error?.info?.error?.data ?? error?.error?.data;
  if (error?.revert?.name) return error.revert.name;
  for (const iface of interfaces) {
    try {
      const parsed = data && iface.parseError(data);
      if (parsed) return parsed.name;
    } catch {}
  }
  return error?.shortMessage ?? error?.message;
}

async function expectRevert(action, expected, interfaces, message) {
  try {
    const result = await action();
    if (result?.wait) await result.wait();
    ok(false, `${message} (did not revert)`);
  } catch (error) {
    const actual = errorName(error, interfaces);
    ok(actual === expected, `${message} -> ${actual}`);
  }
}

// A valid CIDv1 raw multibase shape. It need not resolve during contract-only testing.
function uri(tag) {
  const suffix = `${tag.toLowerCase().replace(/[^a-z2-7]/g, "a")}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`;
  return `ipfs://b${suffix.slice(0, 58)}`;
}

async function main() {
  const provider = new ethers.BrowserProvider(hre.network.provider);
  const [owner, alice, bob, oracle] = await Promise.all([0, 1, 2, 3].map((i) => provider.getSigner(i)));
  const gas = {};
  const network = await provider.getNetwork();
  const deploy = async (name, signer, ...args) => {
    const factory = new ethers.ContractFactory(artifacts[name].abi, artifacts[name].bytecode, signer);
    const contract = await factory.deploy(...args);
    await contract.waitForDeployment();
    gas[`deploy ${name}`] = (await contract.deploymentTransaction().wait()).gasUsed;
    return contract;
  };

  console.log("PortunusCoin");
  const ptc = await deploy("PortunusCoin", owner);
  const ptcAddress = await ptc.getAddress();
  ok(await ptc.totalSupply() === 1_000_000n * E18, "fixed total supply is 1,000,000 PTC");
  ok(await ptc.balanceOf(owner.address) === 500_000n * E18, "university treasury receives 500,000 PTC");
  ok(await ptc.faucetReserve() === 250_000n * E18 && await ptc.meritReserve() === 250_000n * E18,
    "faucet and merit reserves start with independent 250,000 PTC budgets");
  await expectRevert(() => ptc.connect(alice).claimFaucet(), "StudentNotVerified", [ptc.interface], "unverified wallet cannot claim faucet");
  await (await ptc.setStudentVerification(alice.address, true)).wait();
  // Hardhat on Node 25 can cache a failed gas estimate for identical calldata.
  // The explicit limit makes this post-verification transaction execute normally.
  gas.claimFaucet = (await (await ptc.connect(alice).claimFaucet({ gasLimit: 200_000n })).wait()).gasUsed;
  ok(await ptc.balanceOf(alice.address) === 100n * E18, "verified student claims the faucet");
  ok(await ptc.faucetReserve() === 249_900n * E18 && await ptc.meritReserve() === 250_000n * E18,
    "faucet claim cannot consume the merit budget");
  await expectRevert(() => ptc.connect(alice).claimFaucet({ gasLimit: 200_000n }), "FaucetCooldownActive", [ptc.interface], "faucet cooldown is enforced");
  await expectRevert(() => ptc.rewardStudent(bob.address, 25n * E18, "Top grade"), "StudentNotVerified", [ptc.interface], "unverified wallet cannot receive a merit reward");
  await (await ptc.setStudentVerification(bob.address, true)).wait();
  ok(await ptc.isVerifiedStudent(bob.address), "university verification persists on-chain");
  await expectRevert(() => ptc.rewardStudent(bob.address, 0n, ""), "InvalidReward", [ptc.interface], "zero or unexplained rewards are rejected");
  await (await ptc.rewardStudent(bob.address, 25n * E18, "Merit award after verification")).wait();
  ok(await ptc.balanceOf(bob.address) === 25n * E18 && await ptc.meritReserve() === 249_975n * E18,
    "verified student receives a merit reward from only the merit budget");

  console.log("SentientNodes");
  const snInterface = new ethers.Interface(artifacts.SentientNodes.abi);
  await expectRevert(() => deploy("SentientNodes", owner, ptcAddress, 0n), "InvalidMintPrice", [snInterface], "zero mint price is rejected at deployment");
  const nft = await deploy("SentientNodes", owner, ptcAddress, PRICE);
  const nftAddress = await nft.getAddress();
  await (await nft.setAIOracle(oracle.address)).wait();
  ok(await nft.studentRegistry() === ptcAddress && await nft.aiOracle() === oracle.address, "NFT uses the student registry and designated oracle");
  ok(await nft.supportsInterface("0x80ac58cd") && await nft.supportsInterface("0x49064906"), "supports ERC-721 and ERC-4906");
  await expectRevert(() => nft.setMintPrice(0n), "InvalidMintPrice", [nft.interface], "owner cannot set a zero mint price");
  await expectRevert(() => nft.setMintPrice(10_001n * E18), "InvalidMintPrice", [nft.interface], "owner cannot set an unbounded mint price");
  await expectRevert(() => nft.connect(alice).mintWithSignature("ipfs://x", 1n, "0x"), "InvalidMetadataURI", [nft.interface], "bad IPFS CID shape is rejected");

  const signedMint = async (student, metadataURI, deadline = Math.floor(Date.now() / 1000) + 3600, signer = oracle) => {
    const nonce = await nft.nonces(student.address);
    const signature = await signer.signTypedData(
      { name: "SentientNodes", version: "1", chainId: network.chainId, verifyingContract: nftAddress },
      { MintBadge: [
        { name: "student", type: "address" }, { name: "metadataURIHash", type: "bytes32" },
        { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
      ] },
      { student: student.address, metadataURIHash: ethers.keccak256(ethers.toUtf8Bytes(metadataURI)), nonce, deadline },
    );
    return { deadline, signature };
  };

  const firstURI = uri("first");
  await (await ptc.connect(alice).approve(nftAddress, PRICE)).wait();
  const wrongOracleAuth = await signedMint(alice, firstURI, undefined, owner);
  await expectRevert(() => nft.connect(alice).mintWithSignature(firstURI, wrongOracleAuth.deadline, wrongOracleAuth.signature), "InvalidSignature", [nft.interface], "signature from an account other than the oracle is rejected");
  const firstAuth = await signedMint(alice, firstURI);
  const mintReceipt = await (await nft.connect(alice).mintWithSignature(firstURI, firstAuth.deadline, firstAuth.signature)).wait();
  gas.signedMint = mintReceipt.gasUsed;
  ok(await nft.ownerOf(1n) === alice.address && await nft.tokenURI(1n) === firstURI, "oracle-authorized student receives the first badge");
  ok(await nft.nodeLevel(1n) === 1n && await nft.nonces(alice.address) === 1n, "mint initializes level and consumes the student nonce");
  ok(await nft.metadataUsed(ethers.keccak256(ethers.toUtf8Bytes(firstURI))), "metadata cannot be minted again");
  ok(await ptc.balanceOf(alice.address) === 50n * E18, "payment is pulled only after valid authorization");
  const duplicateAuth = await signedMint(alice, firstURI);
  await expectRevert(() => nft.connect(alice).mintWithSignature(firstURI, duplicateAuth.deadline, duplicateAuth.signature), "MetadataAlreadyUsed", [nft.interface], "a signed URI cannot be reused");
  const boundURI = uri("bound");
  const boundAuth = await signedMint(alice, boundURI);
  await expectRevert(() => nft.connect(bob).mintWithSignature(boundURI, boundAuth.deadline, boundAuth.signature), "InvalidSignature", [nft.interface], "authorization is bound to the requested student wallet");
  const expiredURI = uri("expired");
  const expiredAuth = await signedMint(alice, expiredURI, 1);
  await expectRevert(() => nft.connect(alice).mintWithSignature(expiredURI, expiredAuth.deadline, expiredAuth.signature), "SignatureExpired", [nft.interface], "expired authorization is rejected");
  await expectRevert(() => nft.connect(alice).transferFrom(alice.address, bob.address, 1n), "SoulboundToken", [nft.interface], "academic badge cannot be transferred");

  console.log("Evolution and reentrancy");
  const level2 = uri("leveltwo");
  const level3 = uri("levelthree");
  await expectRevert(() => nft.connect(alice).evolveNode(1n, level2), "NotAuthorized", [nft.interface], "student cannot evolve a badge directly");
  await (await nft.evolveNode(1n, level2)).wait();
  await (await nft.connect(oracle).evolveNode(1n, level3)).wait();
  ok(await nft.nodeLevel(1n) === 3n && await nft.tokenURI(1n) === level3, "owner and oracle can evolve a badge to level 3");
  await expectRevert(() => nft.evolveNode(1n, uri("levelfour")), "MaximumEvolutionReached", [nft.interface], "evolution level cap is enforced");

  const attacker = await deploy("ReentrantMinter", owner, nftAddress, ptcAddress);
  const attackerAddress = await attacker.getAddress();
  await (await ptc.setStudentVerification(attackerAddress, true)).wait();
  await (await ptc.transfer(attackerAddress, 100n * E18)).wait();
  const attackerURI = uri("reentry");
  const attackerNonce = await nft.nonces(attackerAddress);
  const attackDeadline = Math.floor(Date.now() / 1000) + 3600;
  const attackSignature = await oracle.signTypedData(
    { name: "SentientNodes", version: "1", chainId: network.chainId, verifyingContract: nftAddress },
    { MintBadge: [
      { name: "student", type: "address" }, { name: "metadataURIHash", type: "bytes32" },
      { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
    ] },
    { student: attackerAddress, metadataURIHash: ethers.keccak256(ethers.toUtf8Bytes(attackerURI)), nonce: attackerNonce, deadline: attackDeadline },
  );
  await expectRevert(() => attacker.attack(attackerURI, attackDeadline, attackSignature), "ReentrancyGuardReentrantCall", [nft.interface], "ERC-721 receiver cannot re-enter signed mint");
  ok(await nft.totalMinted() === 1n, "reentrant transaction leaves the collection unchanged");

  console.log("\nGas used:");
  for (const [name, value] of Object.entries(gas)) console.log(`  ${name.padEnd(24)} ${value.toLocaleString("en-US")}`);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
