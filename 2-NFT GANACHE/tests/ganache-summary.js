// Dumps every transaction of the local Ganache chain (block, sender, function, gas, status)
// to ../reports/data/ganache-transactions.json, decoding calls with the project ABIs.
// Usage: node ganache-summary.js   (Ganache on 127.0.0.1:7545, run `npm run compile` first)
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const artifacts = require("./build/artifacts.json");

const RPC = process.env.RPC_URL || "http://127.0.0.1:7545";
const ifaces = Object.fromEntries(Object.entries(artifacts).map(([n, a]) => [n, new ethers.Interface(a.abi)]));

(async () => {
  const provider = new ethers.JsonRpcProvider(RPC);
  const accounts = await provider.send("eth_accounts", []);
  const roles = { [accounts[0]]: "University Admin", [accounts[1]]: "Student Alice", [accounts[2]]: "Student Bob", [accounts[3]]: "AI Oracle" };
  const role = (a) => roles[a?.toLowerCase()] ?? a;
  const latest = await provider.getBlockNumber();
  const created = {};
  const rows = [];
  for (let b = 1; b <= latest; b++) {
    const block = await provider.getBlock(b, true);
    for (const tx of block.prefetchedTransactions) {
      const rc = await provider.getTransactionReceipt(tx.hash);
      let action = "", contract = "";
      if (!tx.to) {
        // contract creation: identify by matching the init code prefix
        const name = Object.keys(artifacts).find((n) => tx.data.startsWith(artifacts[n].bytecode.slice(0, 2000)));
        action = `deploy ${name ?? "?"}`; contract = name ?? "?";
        created[rc.contractAddress.toLowerCase()] = name;
      } else {
        contract = created[tx.to.toLowerCase()] ?? tx.to;
        try { const p = ifaces[contract].parseTransaction({ data: tx.data }); action = p.name; } catch { action = tx.data.slice(0, 10); }
      }
      rows.push({ block: b, hash: tx.hash, from: role(tx.from), contract, action, gasUsed: Number(rc.gasUsed), status: rc.status === 1 ? "success" : "reverted", address: rc.contractAddress ?? undefined });
    }
  }
  const out = path.join(__dirname, "..", "reports", "data", "ganache-transactions.json");
  fs.writeFileSync(out, JSON.stringify({ rpc: RPC, chainId: Number((await provider.getNetwork()).chainId), accounts: accounts.slice(0, 4), transactions: rows }, null, 2));
  for (const r of rows) console.log(`#${String(r.block).padStart(2)}  ${r.status.padEnd(8)} ${r.from.padEnd(16)} ${r.contract.padEnd(15)} ${r.action.padEnd(22)} ${r.gasUsed}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
