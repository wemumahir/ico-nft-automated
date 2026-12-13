const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n;
const PRICE = 50n * E18;
const DAY = 24 * 60 * 60;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

/**
 * Deterministic CIDv1-raw-style URI: "ipfs://b" + 58 chars from [a-z2-7] (66 chars total).
 * Different tags always give different URIs.
 */
function cidURI(tag) {
  const bytes = ethers.getBytes(
    ethers.concat([
      ethers.keccak256(ethers.toUtf8Bytes(`snode-test-uri:${tag}:0`)),
      ethers.keccak256(ethers.toUtf8Bytes(`snode-test-uri:${tag}:1`)),
    ]),
  );
  let body = "";
  for (let i = 0; i < 58; i++) body += ALPHABET[bytes[i] % 32];
  return `ipfs://b${body}`;
}

async function deployCore() {
  const [owner, alice, bob, carol, oracle, stranger] = await ethers.getSigners();
  const ptc = await (await ethers.getContractFactory("PortunusCoin")).deploy();
  await ptc.waitForDeployment();
  const snode = await (await ethers.getContractFactory("SentientNodes")).deploy(await ptc.getAddress(), PRICE);
  await snode.waitForDeployment();
  await (await snode.setAIOracle(oracle.address)).wait();
  const { chainId } = await ethers.provider.getNetwork();
  return { owner, alice, bob, carol, oracle, stranger, ptc, snode, chainId };
}

const MINT_TYPES = {
  MintBadge: [
    { name: "student", type: "address" },
    { name: "metadataURIHash", type: "bytes32" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

async function latestTimestamp() {
  return (await ethers.provider.getBlock("latest")).timestamp;
}

async function increaseTime(seconds) {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

/** Signs an EIP-712 MintBadge for `student`. Options allow tampering for negative tests. */
async function signMint(ctx, student, uri, opts = {}) {
  const signer = opts.signer ?? ctx.oracle;
  const nonce = opts.nonce ?? (await ctx.snode.nonces(student.address));
  const deadline = opts.deadline ?? (await latestTimestamp()) + 3600;
  const domain = {
    name: "SentientNodes",
    version: "1",
    chainId: ctx.chainId,
    verifyingContract: await ctx.snode.getAddress(),
  };
  const signature = await signer.signTypedData(domain, MINT_TYPES, {
    student: student.address,
    metadataURIHash: ethers.keccak256(ethers.toUtf8Bytes(uri)),
    nonce,
    deadline,
  });
  return { deadline, signature };
}

/** Verifies the student, funds them with PTC and approves the NFT contract. */
async function prepareStudent(ctx, student, { verify = true, fund = 200n * E18, approve = PRICE } = {}) {
  if (verify) await (await ctx.ptc.setStudentVerification(student.address, true)).wait();
  if (fund > 0n) await (await ctx.ptc.transfer(student.address, fund)).wait();
  if (approve > 0n) await (await ctx.ptc.connect(student).approve(await ctx.snode.getAddress(), approve)).wait();
}

async function mint(ctx, student, uri, opts) {
  const { deadline, signature } = await signMint(ctx, student, uri, opts);
  return ctx.snode.connect(student).mintWithSignature(uri, deadline, signature);
}

function revertData(error) {
  const candidates = [
    error?.data,
    error?.data?.data,
    error?.error?.data,
    error?.info?.error?.data,
    error?.info?.error?.data?.data,
  ];
  return candidates.find((d) => typeof d === "string" && d.startsWith("0x") && d.length >= 10);
}

/**
 * Asserts that `action` (a function returning a promise) reverts with the custom error
 * `name` (decoded using the given contracts' ABIs). Optionally checks the decoded args.
 */
async function expectRevert(action, contracts, name, args) {
  const list = Array.isArray(contracts) ? contracts : [contracts];
  let thrown;
  try {
    const tx = await action();
    if (tx?.wait) await tx.wait();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown, `expected revert with ${name}, but the call succeeded`);
  let decoded;
  const data = revertData(thrown);
  if (data) {
    for (const c of list) {
      try {
        decoded = c.interface.parseError(data);
        if (decoded) break;
      } catch {}
    }
  }
  const actual = decoded?.name ?? thrown?.revert?.name;
  if (actual) {
    assert.equal(actual, name, `expected ${name} but reverted with ${actual}`);
    if (args) assert.deepEqual([...(decoded?.args ?? thrown.revert.args)], args);
    return;
  }
  // Fallback: Hardhat's own decoded message.
  assert.ok(
    new RegExp(`custom error '${name}\\(`).test(String(thrown.message)),
    `expected ${name} but got: ${String(thrown.message).slice(0, 300)}`,
  );
}

async function findEvent(receipt, contract, name) {
  const addr = (await contract.getAddress()).toLowerCase();
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== addr) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === name) return parsed;
    } catch {}
  }
  return undefined;
}

module.exports = {
  E18,
  PRICE,
  DAY,
  cidURI,
  deployCore,
  signMint,
  prepareStudent,
  mint,
  expectRevert,
  findEvent,
  latestTimestamp,
  increaseTime,
};
