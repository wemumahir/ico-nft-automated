// Generates two TEST-ONLY wallets (deployer + oracle) and writes them into .env.
// Prints addresses only, never private keys.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const root = path.join(__dirname, "..");
const envPath = path.join(root, ".env");
const examplePath = path.join(root, ".env.example");

function readValue(text, key) {
  const match = text.match(new RegExp(`^${key}=(.*)$`, "m"));
  return match ? match[1].trim() : undefined;
}

function setValue(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(text)) return text.replace(re, () => line);
  return text.replace(/\s*$/, "\n") + line + "\n";
}

function main() {
  let text;
  if (fs.existsSync(envPath)) {
    text = fs.readFileSync(envPath, "utf8");
    const current = readValue(text, "DEPLOYER_PRIVATE_KEY");
    if (current && current !== "0x") {
      console.error(".env already has a DEPLOYER_PRIVATE_KEY. Refusing to overwrite it (.env was not modified).");
      process.exitCode = 1;
      return;
    }
  } else {
    text = fs.readFileSync(examplePath, "utf8");
  }

  const deployer = ethers.Wallet.createRandom();
  const oracle = ethers.Wallet.createRandom();
  text = setValue(text, "DEPLOYER_PRIVATE_KEY", deployer.privateKey);
  text = setValue(text, "ORACLE_PRIVATE_KEY", oracle.privateKey);
  text = setValue(text, "ORACLE_ADDRESS", oracle.address);
  fs.writeFileSync(envPath, text);

  console.log(`Deployer: ${deployer.address}`);
  console.log(`Oracle:   ${oracle.address}`);
  console.log("تحذير: هذه مفاتيح للاختبار فقط - لا تستخدمها على Mainnet ولا ترسل لها أموالاً حقيقية. / WARNING: TEST-ONLY keys, never use them on Mainnet or fund them with real money.");
  console.log("Saved to .env (git-ignored).");
}

main();
