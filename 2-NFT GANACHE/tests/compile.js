// Compiles the project contracts exactly as Remix resolves them:
// "@openzeppelin/contracts@5.4.0/..." -> node_modules/@openzeppelin/contracts/...
// EVM version "paris" (Ganache 2.7 runs the Merge hardfork), optimizer 200 runs.
const fs = require("fs");
const path = require("path");
const solc = require("solc");

const root = path.join(__dirname, "..", "contracts");
const ozDir = path.join(__dirname, "node_modules", "@openzeppelin", "contracts");
const PREFIX = "@openzeppelin/contracts@5.4.0/";

const files = {
  "PortunusCoin.sol": path.join(root, "PortunusCoin.sol"),
  "SentientNodes.sol": path.join(root, "SentientNodes.sol"),
  "ReentrantMinter.sol": path.join(root, "test", "ReentrantMinter.sol"),
};
const sources = Object.fromEntries(Object.entries(files).map(([k, p]) => [k, { content: fs.readFileSync(p, "utf8") }]));

function findImports(p) {
  if (p.startsWith(PREFIX)) return { contents: fs.readFileSync(path.join(ozDir, p.slice(PREFIX.length)), "utf8") };
  return { error: "File not found: " + p };
}

const input = {
  language: "Solidity",
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "paris",
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

console.log("solc", solc.version());
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
let failed = false;
for (const e of out.errors || []) {
  console.log(`[${e.severity}] ${e.formattedMessage}`);
  if (e.severity === "error") failed = true;
}
if (failed) process.exit(1);

const artifacts = {};
for (const file of Object.keys(files)) {
  const name = file.replace(".sol", "");
  const c = out.contracts[file][name];
  artifacts[name] = { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object };
  console.log(`${name}: ${c.evm.bytecode.object.length / 2} bytes init code`);
}
fs.mkdirSync(path.join(__dirname, "build"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "build", "artifacts.json"), JSON.stringify(artifacts));
console.log("Compilation OK");
