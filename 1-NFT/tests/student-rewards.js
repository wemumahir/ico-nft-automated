// Lists every student reward recorded on the chain: merit rewards (StudentRewarded events,
// with their reason), faucet claims, current PTC balances and the SentientNodes badges owned.
// Usage (Ganache on 127.0.0.1:7545, run `npm run compile` once first):
//   node student-rewards.js <PortunusCoin address> <SentientNodes address>
const { ethers } = require("ethers");
const artifacts = require("./build/artifacts.json");

const RPC = process.env.RPC_URL || "http://127.0.0.1:7545";
const [ptcAddr, snAddr] = process.argv.slice(2);
if (!ptcAddr || !snAddr) {
  console.error("usage: node student-rewards.js <PortunusCoin address> <SentientNodes address>");
  process.exit(1);
}

(async () => {
  const provider = new ethers.JsonRpcProvider(RPC);
  const ptc = new ethers.Contract(ptcAddr, artifacts.PortunusCoin.abi, provider);
  const sn = new ethers.Contract(snAddr, artifacts.SentientNodes.abi, provider);
  const accounts = await provider.send("eth_accounts", []);
  const names = { [accounts[0]]: "University Admin", [accounts[1]]: "Student Alice", [accounts[2]]: "Student Bob", [accounts[3]]: "AI Oracle" };
  const who = (a) => names[a.toLowerCase()] ?? a;
  const fmt = (v) => `${ethers.formatUnits(v, 18)} PTC`;

  console.log("MERIT REWARDS (rewardStudent, owner only)");
  for (const e of await ptc.queryFilter(ptc.filters.StudentRewarded(), 0)) {
    console.log(`  block ${e.blockNumber}  ${who(e.args.student).padEnd(14)} +${fmt(e.args.amount).padEnd(9)} reason: "${e.args.reason}"`);
  }
  console.log("\nFAUCET CLAIMS (claimFaucet, once per 24 h)");
  for (const e of await ptc.queryFilter(ptc.filters.FaucetClaimed(), 0)) {
    console.log(`  block ${e.blockNumber}  ${who(e.args.claimer).padEnd(14)} +${fmt(e.args.amount)}`);
  }
  console.log("\nBADGES (SentientNodes NFTs)");
  const total = await sn.totalMinted();
  for (let id = 1n; id <= total; id++) {
    console.log(`  #${id}  owner ${who(await sn.ownerOf(id)).padEnd(14)} ${await sn.tokenURI(id)}`);
  }
  console.log("\nCURRENT PTC BALANCES");
  for (const a of accounts.slice(1, 3)) console.log(`  ${who(a).padEnd(14)} ${fmt(await ptc.balanceOf(a))}`);
  console.log(`  Reserve        ${fmt(await ptc.faucetReserve())} (left for future rewards and faucet claims)`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
