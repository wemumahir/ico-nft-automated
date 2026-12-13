// Read-only security checks for the contracts already deployed on Ganache.
// Usage: node security-check.js <PortunusCoin address> <SentientNodes address>
const { ethers } = require("ethers");
const artifacts = require("./build/artifacts.json");

const RPC = process.env.RPC_URL || "http://127.0.0.1:7545";
const [ptcAddr, snAddr] = process.argv.slice(2);
if (!ptcAddr || !snAddr) {
  console.error("usage: node security-check.js <PortunusCoin address> <SentientNodes address>");
  process.exit(1);
}
const ptcIface = new ethers.Interface(artifacts.PortunusCoin.abi);
const snIface = new ethers.Interface(artifacts.SentientNodes.abi);

function cidURI(tag) {
  const suffix = `${tag.toLowerCase().replace(/[^a-z2-7]/g, "a")}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`;
  return `ipfs://b${suffix.slice(0, 58)}`;
}
function decodeRevert(error) {
  const candidates = [error?.data, error?.data?.result, error?.data?.data, error?.error?.data];
  const data = candidates.find((item) => typeof item === "string" && item.startsWith("0x") && item.length >= 10);
  if (!data) return { name: "(no revert data)", text: error?.message ?? String(error) };
  for (const iface of [snIface, ptcIface]) {
    try {
      const decoded = iface.parseError(data);
      if (decoded) return { name: decoded.name, text: `${decoded.name}(${decoded.args.join(", ")})` };
    } catch {}
  }
  return { name: "(unknown)", text: data };
}
async function expectRevert(provider, label, from, to, iface, fn, args, expected) {
  try {
    await provider.send("eth_call", [{ from, to, data: iface.encodeFunctionData(fn, args) }, "latest"]);
    console.log(`  FAIL  ${label}\n        call succeeded but should have reverted`);
    return false;
  } catch (error) {
    const decoded = decodeRevert(error?.error ?? error?.info?.error ?? error);
    const pass = decoded.name === expected;
    console.log(`  ${pass ? "PASS" : "FAIL"}  ${label}\n        -> ${decoded.text}`);
    return pass;
  }
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC);
  const [admin, alice, bob] = await provider.send("eth_accounts", []);
  const network = await provider.getNetwork();
  console.log(`Security checks on ${RPC} (chain id ${network.chainId})`);
  console.log(`  PortunusCoin  ${ptcAddr}\n  SentientNodes ${snAddr}\n`);
  const validURI = cidURI("security");
  const results = [
    await expectRevert(provider, "Mint with an invalid IPFS CID", alice, snAddr, snIface, "mintWithSignature", ["ipfs://x", 1n, "0x"], "InvalidMetadataURI"),
    await expectRevert(provider, "Mint after an expired deadline", alice, snAddr, snIface, "mintWithSignature", [validURI, 1n, "0x"], "SignatureExpired"),
    await expectRevert(provider, "Student calls owner-only rewardStudent()", alice, ptcAddr, ptcIface, "rewardStudent", [alice, 10n ** 21n, "self-reward"], "OwnableUnauthorizedAccount"),
    await expectRevert(provider, "Student changes the mint price", alice, snAddr, snIface, "setMintPrice", [0n], "OwnableUnauthorizedAccount"),
    await expectRevert(provider, "Student evolves a badge", alice, snAddr, snIface, "evolveNode", [1n, validURI], "NotAuthorized"),
    await expectRevert(provider, "Admin evolves a nonexistent badge", admin, snAddr, snIface, "evolveNode", [999n, validURI], "ERC721NonexistentToken"),
    await expectRevert(provider, "Reward exceeds the independent merit reserve", admin, ptcAddr, ptcIface, "rewardStudent", [bob, 10n ** 24n, "too much"], "InsufficientReserve"),
  ];
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} security checks passed`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
