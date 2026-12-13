// Pin every locally generated raw-CID file to a local Kubo node.
//
// Usage:
//   KUBO_API_URL=http://127.0.0.1:5001 node pin-to-kubo.js
//
// The AI pipeline deliberately creates files under 256 KiB and addresses them
// as raw CIDv1 blocks. `block/put?format=raw` preserves those exact CIDs; a
// normal `ipfs add` would wrap the files in UnixFS and produce different CIDs.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const config = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
const api = (process.env.KUBO_API_URL || config.ipfs.kuboApi || "http://127.0.0.1:5001").replace(/\/$/, "");
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const mime = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".json": "application/json" };

function base32(bytes) {
  let bits = 0; let value = 0; let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  return out + (bits ? B32[(value << (5 - bits)) & 31] : "");
}
function cidV1Raw(data) {
  const digest = crypto.createHash("sha256").update(data).digest();
  return `b${base32(Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), digest]))}`;
}
function filesIn(dir, output = []) {
  if (!fs.existsSync(dir)) return output;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) filesIn(full, output);
    else if (mime[path.extname(entry.name).toLowerCase()] && entry.name !== "manifest.json") output.push(full);
  }
  return output;
}
async function pin(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.length > 262_144) throw new Error(`${file} is larger than the raw-CID limit`);
  const expected = cidV1Raw(bytes);
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime[path.extname(file).toLowerCase()] }), path.basename(file));
  const response = await fetch(`${api}/api/v0/block/put?format=raw&mhtype=sha2-256&cid-version=1&pin=true`, {
    method: "POST", body: form, signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(async () => ({ Message: await response.text() }));
  if (!response.ok) throw new Error(body.Message || `Kubo returned HTTP ${response.status}`);
  if (body.Key !== expected) throw new Error(`CID mismatch for ${path.basename(file)}: expected ${expected}, Kubo returned ${body.Key}`);
  return expected;
}

async function main() {
  const files = [...new Set(config.ipfs.localDirs.flatMap((d) => filesIn(path.resolve(ROOT, d))))];
  if (!files.length) throw new Error("no generated images or metadata found");
  console.log(`Pinning ${files.length} raw CIDv1 files to ${api}`);
  for (const file of files) console.log(`  ${await pin(file)}  ${path.relative(ROOT, file)}`);
  console.log("All files are pinned with the same CIDs used by the contracts.");
}

main().catch((error) => { console.error(`Pinning failed: ${error.message}`); process.exitCode = 1; });
