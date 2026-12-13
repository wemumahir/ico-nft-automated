// Deploy the hardened local contracts to Ganache and update platform/config.json.
// Run after Ganache starts:  cd platform && node deploy-local.js
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = __dirname;
const configPath = path.join(ROOT, "config.json");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const artifacts = JSON.parse(fs.readFileSync(path.join(ROOT, "..", "tests", "build", "artifacts.json"), "utf8"));

async function deploy(name, signer, ...args) {
  const artifact = artifacts[name];
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, signer);
  const contract = await factory.deploy(...args);
  await contract.waitForDeployment();
  console.log(`${name}:`, await contract.getAddress());
  return contract;
}

async function main() {
  const provider = new ethers.JsonRpcProvider(config.ganacheRpc);
  const accounts = await provider.send("eth_accounts", []);
  if (accounts.length < 4) throw new Error("Ganache needs at least four unlocked accounts (admin, student, student, oracle).");
  const admin = await provider.getSigner(accounts[0]);
  const ptc = await deploy("PortunusCoin", admin);
  const snode = await deploy("SentientNodes", admin, await ptc.getAddress(), ethers.parseUnits("50", 18));

  const oracleIndex = config.ai.oracleAccountIndex ?? 3;
  if (!accounts[oracleIndex]) throw new Error(`oracle account ${oracleIndex} is unavailable`);
  await (await snode.setAIOracle(accounts[oracleIndex])).wait();
  console.log("AI oracle:", accounts[oracleIndex]);

  for (const person of config.people) {
    if (person.index > 0 && person.index !== oracleIndex && accounts[person.index]) {
      await (await ptc.setStudentVerification(accounts[person.index], true)).wait();
      console.log("Verified student:", person.name, accounts[person.index]);
    }
  }

  config.contracts.PortunusCoin = await ptc.getAddress();
  config.contracts.SentientNodes = await snode.getAddress();
  config.knownContracts = {};
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  console.log("Updated platform/config.json. Start the platform with npm start.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
