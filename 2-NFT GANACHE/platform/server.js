// Portunus Rewards Platform — local server
//
//   /            the web app (public/)
//   /rpc         JSON-RPC proxy to Ganache, so the browser talks to the chain through one origin
//   /ipfs/<cid>  local IPFS gateway: serves the files produced by the AI pipeline by their CID
//                (same CIDv1 the pipeline computes), falling back to a public gateway
//   /api/ai/*    runs ai-pipeline/generate_nft.py (Stable Diffusion Turbo) as background jobs
//   /api/*       configuration, health, artworks and the student directory
//
// Start with `npm start`, then open http://127.0.0.1:3000 (Ganache must be running).

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const { ethers } = require("ethers");

const ROOT = __dirname;
const config = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
const chainProvider = new ethers.JsonRpcProvider(config.ganacheRpc);
const PTC_ABI = ["function isVerifiedStudent(address) view returns (bool)", "function owner() view returns (address)"];
const SNODE_AUTH_ABI = [
  "function aiOracle() view returns (address)",
  "function nonces(address) view returns (uint256)",
  "function metadataUsed(bytes32) view returns (bool)",
];
const rel = (p) => path.resolve(ROOT, p);
const DATA = path.join(ROOT, "data");
const JOBS_DIR = path.join(DATA, "jobs");
const JOBS_FILE = path.join(DATA, "jobs.json");
const PEOPLE_FILE = path.join(DATA, "people.json");
const APPROVALS_FILE = path.join(DATA, "artwork-approvals.json");
const DECISIONS_FILE = path.join(DATA, "artwork-decisions.json");
fs.mkdirSync(JOBS_DIR, { recursive: true });

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};
const adminChallenges = new Map();
const adminSessions = new Map();
const ADMIN_TTL_MS = 15 * 60_000;
async function universityAdmin() {
  return (await new ethers.Contract(config.contracts.PortunusCoin, PTC_ABI, chainProvider).owner()).toLowerCase();
}
function requireAdmin(req, res, next) {
  const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  const session = token && adminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) adminSessions.delete(token);
    return res.status(401).json({ error: "university administrator authentication is required" });
  }
  req.admin = session.address;
  next();
}
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
// Accept approval records produced by earlier local versions, then use the
// explicit decision journal for all new reviews (approved / rejected + reason).
const decisions = () => {
  const saved = readJson(DECISIONS_FILE, null);
  if (Array.isArray(saved)) return saved;
  return readJson(APPROVALS_FILE, []).map((a) => ({ ...a, status: "approved", reason: "" }));
};
const decisionFor = (artworkId, student) => decisions().find((d) =>
  d.artworkId === artworkId && d.student?.toLowerCase() === student.toLowerCase());
function saveDecision(decision) {
  const list = decisions().filter((d) => !(d.artworkId === decision.artworkId && d.student?.toLowerCase() === decision.student.toLowerCase()));
  list.push(decision);
  writeJson(DECISIONS_FILE, list.slice(-500));
}

// --------------------------------------------------------------------------- IPFS (content addressing)
// A file of at most 256 KiB is a single raw block in IPFS, so its CIDv1 is
// <0x01 version><0x55 raw codec><0x12 sha2-256><0x20 length><digest>, multibase base32 ("b…").
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
function base32(bytes) {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function cidV1Raw(buf) {
  const digest = crypto.createHash("sha256").update(buf).digest();
  return "b" + base32(Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), digest]));
}

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".json": "application/json" };
const ipfsIndex = new Map(); // cid -> { file, type }
function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { scanDir(full); continue; }
    const type = MIME[path.extname(entry.name).toLowerCase()];
    if (!type || entry.name === "manifest.json") continue;
    const buf = fs.readFileSync(full);
    if (buf.length <= 262144) ipfsIndex.set(cidV1Raw(buf), { file: full, type });
  }
}
function rescanIpfs() {
  ipfsIndex.clear();
  for (const d of config.ipfs.localDirs) scanDir(rel(d));
}
rescanIpfs();

// --------------------------------------------------------------------------- artworks (AI pipeline outputs)
function artworksIn(dir, source, jobId) {
  const manifest = readJson(path.join(dir, "manifest.json"), {});
  return Object.entries(manifest).map(([stem, e]) => {
    const metaFile = path.join(dir, "metadata", e.metadata);
    const metadata = readJson(metaFile, null);
    let createdAt = 0;
    try { createdAt = fs.statSync(metaFile).mtimeMs; } catch {}
    return {
      id: jobId ? `studio:${jobId}` : `pipeline:${stem}`,
      source, jobId: jobId || null, stem,
      imageCid: e.image_cid, metadataCid: e.metadata_cid, tokenUri: e.token_uri,
      imageUrl: `/ipfs/${e.image_cid}`, metadata, createdAt,
    };
  });
}
function allArtworks() {
  const list = artworksIn(rel("../ai-pipeline/output"), "pipeline");
  if (fs.existsSync(JOBS_DIR)) {
    for (const id of fs.readdirSync(JOBS_DIR)) list.push(...artworksIn(path.join(JOBS_DIR, id), "studio", id));
  }
  return list.filter((a) => a.metadata).sort((a, b) => b.createdAt - a.createdAt);
}

// --------------------------------------------------------------------------- AI jobs
const AI = {
  python: rel(config.ai.python),
  script: rel(config.ai.script),
  serviceScript: rel(config.ai.serviceScript || "../ai-pipeline/ai_service.py"),
  serviceUrl: config.ai.serviceUrl || "",
};
const aiAvailable = () => fs.existsSync(AI.python) && fs.existsSync(AI.script);
const aiEnv = { ...process.env, HF_HUB_OFFLINE: "1", PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" };
let aiWorker = null;
let aiOptions = null;
function loadAiOptions() {
  if (!aiAvailable()) return;
  execFile(AI.python, [AI.script, "--options-json"], { cwd: path.dirname(AI.script), env: aiEnv, timeout: 60000 },
    (err, stdout) => {
      if (err) { console.warn("[ai] could not read pipeline options:", err.message); return; }
      try { aiOptions = JSON.parse(stdout.trim().split(/\r?\n/).pop()); } catch (e) { console.warn("[ai] bad options JSON"); }
    });
}
loadAiOptions();

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function workerHealth() {
  if (!AI.serviceUrl) return { enabled: false, online: false };
  try {
    const response = await fetch(`${AI.serviceUrl}/health`, { signal: AbortSignal.timeout(1500) });
    const body = await response.json();
    return { enabled: true, online: response.ok && body.ok === true, modelLoaded: !!body.modelLoaded };
  } catch {
    return { enabled: true, online: false, modelLoaded: false };
  }
}
function startAiWorker() {
  if (!AI.serviceUrl || !aiAvailable() || !fs.existsSync(AI.serviceScript)) return;
  let port;
  try {
    const url = new URL(AI.serviceUrl);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") throw new Error("AI worker URL must be local");
    port = url.port || "80";
  } catch (error) {
    console.warn(`[ai] persistent worker disabled: ${error.message}`);
    return;
  }
  aiWorker = spawn(AI.python, ["-m", "uvicorn", "ai_service:app", "--host", "127.0.0.1", "--port", port, "--no-access-log"], {
    cwd: path.dirname(AI.serviceScript), env: aiEnv, windowsHide: true,
  });
  aiWorker.stdout.on("data", (chunk) => console.log(`[ai worker] ${chunk.toString("utf8").trim()}`));
  aiWorker.stderr.on("data", (chunk) => console.warn(`[ai worker] ${chunk.toString("utf8").trim()}`));
  aiWorker.on("error", (error) => console.warn(`[ai] persistent worker could not start: ${error.message}`));
  aiWorker.on("exit", (code) => { aiWorker = null; if (code && code !== 0) console.warn(`[ai] persistent worker exited (${code}); using one-shot fallback`); });
}
async function generateWithWorker(job, outDir) {
  // Give the automatically launched worker time to bind before falling back.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const health = await workerHealth();
    if (health.online) break;
    if (attempt === 11) throw new Error("persistent AI worker is unavailable");
    await pause(500);
  }
  job.log.push("Persistent AI worker: reusing the loaded SD-Turbo model.");
  const p = job.params;
  const response = await fetch(`${AI.serviceUrl}/generate`, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15 * 60_000),
    body: JSON.stringify({ jobId: job.id, name: p.name, nodeClass: p.nodeClass, coreColor: p.coreColor,
      level: p.level, achievement: p.achievement, seed: p.seed, outputDir: outDir }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.detail || result.error || `AI worker returned HTTP ${response.status}`);
  job.log.push("Persistent worker completed the artwork.");
}
startAiWorker();
process.once("exit", () => { if (aiWorker && !aiWorker.killed) aiWorker.kill(); });

const jobs = new Map(readJson(JOBS_FILE, []).map((j) => [j.id, j]));
for (const j of jobs.values()) if (j.status === "queued" || j.status === "running") { j.status = "error"; j.error = "interrupted (server restarted)"; }
const queue = [];
let running = null;
const persistJobs = () => writeJson(JOBS_FILE, [...jobs.values()].slice(-100));
const NOISE = /Loading pipeline components|it\/s\]|s\/it\]|oneDNN|absl::|All log messages before|Xet Storage|hf_xet/;

function enqueueJob(params) {
  const id = Date.now().toString(36) + crypto.randomBytes(3).toString("hex");
  const job = { id, status: "queued", params, createdAt: Date.now(), log: [] };
  jobs.set(id, job);
  queue.push(job);
  persistJobs();
  pump();
  return job;
}

function runOneShot(job, outDir, finish) {
  const p = job.params;
  const args = [AI.script, "--job-id", job.id, "--name", p.name, "--node-class", p.nodeClass,
    "--core-color", p.coreColor, "--level", String(p.level), "--achievement", p.achievement,
    "--seed", String(p.seed), "--size", "384", "--out-dir", outDir];
  const child = spawn(AI.python, args, { cwd: path.dirname(AI.script), env: aiEnv, windowsHide: true });
  const onData = (chunk) => {
    for (const line of chunk.toString("utf8").split(/\r?\n|\r/)) {
      const t = line.trim();
      if (t && !NOISE.test(t)) job.log.push(t.slice(0, 400));
    }
    if (job.log.length > 120) job.log.splice(0, job.log.length - 120);
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("error", (e) => finish(false, `could not start Python: ${e.message}`));
  child.on("close", (code) => { if (job.status === "running") finish(code === 0, `generate_nft.py exited with code ${code}`); });
}

function pump() {
  if (running || queue.length === 0) return;
  const job = queue.shift();
  running = job;
  job.status = "running";
  job.startedAt = Date.now();
  const outDir = path.join(JOBS_DIR, job.id);
  const finish = (ok, error) => {
    job.finishedAt = Date.now();
    running = null;
    if (ok) {
      const art = artworksIn(outDir, "studio", job.id)[0];
      if (art) { job.status = "done"; job.result = art; rescanIpfs(); }
      else { job.status = "error"; job.error = "the pipeline finished but produced no metadata"; }
    } else {
      job.status = "error";
      job.error = error;
    }
    persistJobs();
    pump();
  };
  if (!AI.serviceUrl) return runOneShot(job, outDir, finish);
  generateWithWorker(job, outDir)
    .then(() => finish(true))
    .catch((error) => {
      job.log.push(`Persistent worker unavailable (${error.message}); using one-shot fallback.`);
      runOneShot(job, outDir, finish);
    });
}

function validateJob(b) {
  const text = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const classes = aiOptions ? Object.keys(aiOptions.classes) : ["Oracle", "Sentinel", "Scholar", "Architect"];
  if (!text(b.name, 60)) return "name is required (max 60 characters)";
  if (!classes.includes(b.nodeClass)) return `nodeClass must be one of ${classes.join(", ")}`;
  if (typeof b.coreColor !== "string" || !/^[A-Za-z][A-Za-z ]{1,24}$/.test(b.coreColor)) return "coreColor must be a colour name (letters only)";
  if (!int(b.level, 1, 3)) return "level must be 1, 2 or 3";
  if (!text(b.achievement, 80)) return "achievement is required (max 80 characters)";
  if (!int(b.seed, 0, 2147483647)) return "seed must be an integer between 0 and 2147483647";
  if (b.purpose === "evolve" && !int(b.tokenId, 1, 1000)) return "an existing tokenId is required to evolve a badge";
  if (b.purpose !== "evolve" && !ethers.isAddress(b.student || "")) return "a verified student wallet is required for a new badge request";
  return null;
}

// --------------------------------------------------------------------------- people directory
async function ganacheAccounts() {
  const r = await fetch(config.ganacheRpc, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_accounts", params: [] }),
    signal: AbortSignal.timeout(4000),
  });
  return (await r.json()).result || [];
}
async function people() {
  const overrides = readJson(PEOPLE_FILE, []);
  const byAddr = new Map();
  let accounts = [];
  try { accounts = await ganacheAccounts(); } catch {}
  for (const p of config.people) {
    if (accounts[p.index]) byAddr.set(accounts[p.index].toLowerCase(), { address: accounts[p.index], name: p.name, ganacheIndex: p.index });
  }
  accounts.forEach((a, i) => { if (!byAddr.has(a.toLowerCase())) byAddr.set(a.toLowerCase(), { address: a, name: `Account ${i}`, ganacheIndex: i }); });
  for (const o of overrides) {
    const k = o.address.toLowerCase();
    byAddr.set(k, { ...(byAddr.get(k) || { address: o.address, ganacheIndex: null }), name: o.name, registered: true });
  }
  return [...byAddr.values()];
}

// --------------------------------------------------------------------------- HTTP
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(ROOT, "public")));
// ethers' package "exports" hides dist/, so serve the browser bundle by path.
app.get("/vendor/ethers.umd.min.js", (req, res) => res.sendFile(path.join(ROOT, "node_modules", "ethers", "dist", "ethers.umd.min.js")));

const ALLOWED_RPC_METHODS = new Set([
  "eth_blockNumber", "eth_chainId", "eth_getBalance", "eth_call",
  "eth_estimateGas", "eth_sendRawTransaction", "eth_sendTransaction",
  "eth_getTransactionReceipt", "eth_getTransactionByHash",
  "eth_getBlockByNumber", "eth_getLogs", "eth_accounts", "net_version"
]);

app.post("/rpc", async (req, res) => {
  const isAllowed = (b) => b && typeof b.method === "string" && ALLOWED_RPC_METHODS.has(b.method);
  if (Array.isArray(req.body)) {
    if (req.body.some((b) => !isAllowed(b))) {
      return res.status(403).json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "RPC method blocked by platform security policy" } });
    }
  } else if (!isAllowed(req.body)) {
    return res.status(403).json({ jsonrpc: "2.0", id: req.body?.id ?? null, error: { code: -32601, message: "RPC method blocked by platform security policy" } });
  }

  try {
    const r = await fetch(config.ganacheRpc, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(req.body), signal: AbortSignal.timeout(30000),
    });
    res.status(r.status).type("application/json").send(await r.text());
  } catch {
    const error = (id) => ({ jsonrpc: "2.0", id: id ?? null, error: { code: -32603,
      message: `Ganache is not reachable at ${config.ganacheRpc}. Start the PortunusCOIN-SentientNodes workspace in Ganache.` } });
    res.json(Array.isArray(req.body) ? req.body.map((b) => error(b.id)) : error(req.body && req.body.id));
  }
});

app.get("/ipfs/:cid", async (req, res) => {
  const cid = req.params.cid;
  if (!/^(b[a-z2-7]{50,70}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/.test(cid)) return res.status(400).json({ error: "not a CID" });
  let hit = ipfsIndex.get(cid);
  if (!hit) { rescanIpfs(); hit = ipfsIndex.get(cid); }
  if (hit) {
    res.set({ "Cache-Control": "public, max-age=31536000, immutable", "X-Ipfs-Source": "local" });
    return res.type(hit.type).sendFile(hit.file);
  }
  if (config.ipfs.publicGateway) {
    try {
      const r = await fetch(config.ipfs.publicGateway + cid, { signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        res.set("X-Ipfs-Source", "public-gateway");
        res.type(r.headers.get("content-type") || "application/octet-stream");
        return res.send(Buffer.from(await r.arrayBuffer()));
      }
    } catch {}
  }
  res.status(404).json({ error: "CID not found locally nor on the public gateway", cid });
});

app.get("/api/config", (req, res) => {
  res.json({
    chainId: config.chainId,
    rpc: "/rpc",
    ganacheRpc: config.ganacheRpc,
    contracts: config.contracts,
    knownContracts: config.knownContracts || {},
    abis: {
      PortunusCoin: readJson(path.join(ROOT, "abi", "PortunusCoin.json"), []),
      SentientNodes: readJson(path.join(ROOT, "abi", "SentientNodes.json"), []),
    },
    ipfsGateway: "/ipfs/",
    ai: aiOptions ? { ...aiOptions, available: aiAvailable() } : { available: false },
  });
});

app.get("/api/health", async (req, res) => {
  let ganache = { ok: false, rpc: config.ganacheRpc };
  try {
    const r = await fetch(config.ganacheRpc, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }, { jsonrpc: "2.0", id: 2, method: "eth_blockNumber", params: [] }]),
      signal: AbortSignal.timeout(4000),
    });
    const [c, b] = await r.json();
    ganache = { ok: true, rpc: config.ganacheRpc, chainId: parseInt(c.result, 16), block: parseInt(b.result, 16) };
  } catch {}
  res.json({ ganache, ai: { available: aiAvailable(), ready: !!aiOptions, busy: !!running, queued: queue.length, worker: await workerHealth() }, ipfs: { files: ipfsIndex.size } });
});

app.get("/api/people", async (req, res) => res.json(await people()));
app.post("/api/admin/challenge", async (req, res) => {
  const address = req.body?.address;
  if (!ethers.isAddress(address)) return res.status(400).json({ error: "valid wallet address required" });
  try {
    if ((await universityAdmin()) !== address.toLowerCase()) return res.status(403).json({ error: "only the university owner wallet can authenticate" });
    const message = `Portunus Rewards local admin authentication\nAddress: ${ethers.getAddress(address)}\nNonce: ${crypto.randomBytes(24).toString("hex")}`;
    adminChallenges.set(address.toLowerCase(), { message, expiresAt: Date.now() + 120_000 });
    res.json({ message });
  } catch { res.status(503).json({ error: "could not verify university owner from Ganache" }); }
});
app.post("/api/admin/session", async (req, res) => {
  const { address, signature } = req.body || {};
  const key = typeof address === "string" ? address.toLowerCase() : "";
  const challenge = adminChallenges.get(key);
  adminChallenges.delete(key);
  if (!challenge || challenge.expiresAt < Date.now() || typeof signature !== "string") return res.status(401).json({ error: "admin challenge expired or missing" });
  try {
    if ((await universityAdmin()) !== key || ethers.verifyMessage(challenge.message, signature).toLowerCase() !== key) return res.status(403).json({ error: "administrator signature is invalid" });
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = Date.now() + ADMIN_TTL_MS;
    adminSessions.set(token, { address: key, expiresAt });
    res.json({ token, expiresAt });
  } catch { res.status(403).json({ error: "administrator signature is invalid" }); }
});
app.post("/api/people", requireAdmin, async (req, res) => {
  const { address, name } = req.body || {};
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) return res.status(400).json({ error: "invalid address" });
  if (typeof name !== "string" || !name.trim() || name.length > 40) return res.status(400).json({ error: "name is required (max 40 characters)" });
  const list = readJson(PEOPLE_FILE, []).filter((p) => p.address.toLowerCase() !== address.toLowerCase());
  list.push({ address, name: name.trim() });
  writeJson(PEOPLE_FILE, list);
  res.json(await people());
});

app.get("/api/artworks", (req, res) => res.json(allArtworks()));

// The local oracle signs only generated, unminted artworks for verified student
// wallets. The private key remains inside Ganache's unlocked local account; it
// is never returned to the browser or stored in this project.
app.post("/api/mint-authorizations", async (req, res) => {
  const { artworkId, student } = req.body || {};
  if (typeof artworkId !== "string" || !ethers.isAddress(student)) {
    return res.status(400).json({ error: "artworkId and a valid student address are required" });
  }
  const artwork = allArtworks().find((a) => a.id === artworkId);
  if (!artwork?.tokenUri) return res.status(404).json({ error: "unknown artwork" });
  try {
    const ptc = new ethers.Contract(config.contracts.PortunusCoin, PTC_ABI, chainProvider);
    const sn = new ethers.Contract(config.contracts.SentientNodes, SNODE_AUTH_ABI, chainProvider);
    const studentAddress = ethers.getAddress(student);
    if (!await ptc.isVerifiedStudent(studentAddress)) {
      return res.status(403).json({ error: "student wallet is not verified by the university" });
    }
    const decision = decisionFor(artworkId, studentAddress);
    if (decision?.status === "rejected") return res.status(403).json({ error: `university rejected this artwork request${decision.reason ? `: ${decision.reason}` : ""}` });
    if (decision?.status !== "approved") return res.status(403).json({ error: "this artwork still needs university approval" });
    const uriHash = ethers.keccak256(ethers.toUtf8Bytes(artwork.tokenUri));
    if (await sn.metadataUsed(uriHash)) return res.status(409).json({ error: "this artwork has already been used" });
    const accounts = await ganacheAccounts();
    const oracleAddress = accounts[config.ai.oracleAccountIndex];
    if (!oracleAddress) return res.status(503).json({ error: "configured local oracle account is unavailable" });
    if ((await sn.aiOracle()).toLowerCase() !== oracleAddress.toLowerCase()) {
      return res.status(503).json({ error: "SentientNodes aiOracle does not match the configured local oracle account" });
    }
    const nonce = await sn.nonces(studentAddress);
    const deadline = Math.floor(Date.now() / 1000) + (config.ai.authorizationLifetimeSeconds || 3600);
    const signer = await chainProvider.getSigner(oracleAddress);
    const signature = await signer.signTypedData(
      { name: "SentientNodes", version: "1", chainId: config.chainId, verifyingContract: config.contracts.SentientNodes },
      { MintBadge: [
        { name: "student", type: "address" }, { name: "metadataURIHash", type: "bytes32" },
        { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
      ] },
      { student: studentAddress, metadataURIHash: uriHash, nonce, deadline }
    );
    res.json({ metadataURI: artwork.tokenUri, deadline, signature, nonce: nonce.toString() });
  } catch (error) {
    console.warn("[mint authorization]", error.message);
    res.status(503).json({ error: "could not issue local mint authorization; confirm Ganache and the deployed contracts are current" });
  }
});

function publicJob(job) {
  const artworkId = job.result?.id || `studio:${job.id}`;
  const student = job.params?.student;
  const decision = student ? decisionFor(artworkId, student) : null;
  return { ...job, review: student ? (decision || { status: "pending", reason: "" }) : null };
}
app.get("/api/ai/jobs", (req, res) => res.json([...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map(publicJob)));
app.get("/api/ai/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "unknown job" });
  res.json({ ...publicJob(job), position: job.status === "queued" ? queue.indexOf(job) + 1 : 0 });
});
app.get("/api/admin/artwork-requests", requireAdmin, (req, res) => {
  const requests = allArtworks().filter((a) => a.source === "studio").map((a) => {
    const job = jobs.get(a.jobId);
    const student = job?.params?.student || null;
    const decision = student && decisionFor(a.id, student);
    return { artworkId: a.id, student, name: a.metadata?.name || "Artwork", createdAt: a.createdAt,
      status: decision?.status || "pending", reason: decision?.reason || "" };
  }).filter((a) => a.student).sort((a, b) => b.createdAt - a.createdAt);
  res.json(requests);
});
app.post("/api/admin/artwork-approvals", requireAdmin, async (req, res) => {
  const { artworkId, student } = req.body || {};
  if (typeof artworkId !== "string" || !ethers.isAddress(student)) return res.status(400).json({ error: "artworkId and valid student address are required" });
  const artwork = allArtworks().find((a) => a.id === artworkId);
  const job = artwork?.jobId && jobs.get(artwork.jobId);
  const studentAddress = ethers.getAddress(student);
  if (!artwork || job?.params?.student?.toLowerCase() !== studentAddress.toLowerCase()) return res.status(404).json({ error: "matching artwork request not found" });
  saveDecision({ artworkId, student: studentAddress, status: "approved", reason: "", reviewedBy: req.admin, reviewedAt: Date.now() });
  res.json({ ok: true });
});
app.post("/api/admin/artwork-rejections", requireAdmin, async (req, res) => {
  const { artworkId, student, reason } = req.body || {};
  if (typeof artworkId !== "string" || !ethers.isAddress(student)) return res.status(400).json({ error: "artworkId and valid student address are required" });
  if (typeof reason !== "string" || !reason.trim() || reason.length > 240 || /[\u0000-\u001f]/.test(reason)) return res.status(400).json({ error: "a rejection reason is required (max 240 characters)" });
  const artwork = allArtworks().find((a) => a.id === artworkId);
  const job = artwork?.jobId && jobs.get(artwork.jobId);
  const studentAddress = ethers.getAddress(student);
  if (!artwork || job?.params?.student?.toLowerCase() !== studentAddress.toLowerCase()) return res.status(404).json({ error: "matching artwork request not found" });
  saveDecision({ artworkId, student: studentAddress, status: "rejected", reason: reason.trim(), reviewedBy: req.admin, reviewedAt: Date.now() });
  res.json({ ok: true });
});
const clientGenHistory = new Map(); // ip -> lastGenTimestamp

app.post("/api/ai/generate", async (req, res) => {
  if (!aiAvailable()) return res.status(503).json({ error: `AI pipeline not found (${AI.python})` });
  if (queue.length >= 6) {
    return res.status(429).json({ error: "AI generation queue is full (max 6 queued jobs). Please wait for active generations to finish." });
  }
  const ip = req.ip || req.socket?.remoteAddress || "local";
  const now = Date.now();
  const last = clientGenHistory.get(ip) || 0;
  if (now - last < 20000) {
    return res.status(429).json({ error: "Rate limit: please wait 20 seconds between AI generation requests." });
  }

  const b = req.body || {};
  const error = validateJob(b);
  if (error) return res.status(400).json({ error });
  if (b.purpose !== "evolve") {
    try {
      const student = ethers.getAddress(b.student);
      const ptc = new ethers.Contract(config.contracts.PortunusCoin, PTC_ABI, chainProvider);
      if (!await ptc.isVerifiedStudent(student)) return res.status(403).json({ error: "student wallet is not verified by the university" });
    } catch {
      return res.status(503).json({ error: "could not verify the student wallet on Ganache" });
    }
  }

  clientGenHistory.set(ip, now);
  const job = enqueueJob({
    tokenId: b.purpose === "evolve" ? b.tokenId : null, student: b.purpose === "evolve" ? null : ethers.getAddress(b.student), name: b.name.trim(), nodeClass: b.nodeClass, coreColor: b.coreColor.trim(),
    level: b.level, achievement: b.achievement.trim(), seed: b.seed, purpose: b.purpose === "evolve" ? "evolve" : "mint",
  });
  res.status(202).json(job);
});

app.listen(config.port, "127.0.0.1", () => {
  console.log(`\n  Portunus Rewards Platform  →  http://127.0.0.1:${config.port}`);
  console.log(`  Ganache RPC: ${config.ganacheRpc}   |   IPFS files indexed: ${ipfsIndex.size}   |   AI pipeline: ${aiAvailable() ? "found" : "NOT FOUND"}\n`);
});
