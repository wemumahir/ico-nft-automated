// Blockchain layer: provider, contracts, snapshot loading, transactions and error decoding.
import { fmtPTC, ipfsToUrl } from "./ui.js";
const { ethers } = window;

let cfg, provider;
const ifaces = {};
const contracts = {};
const metaCache = new Map();
const blockTimes = new Map();

export function init(config) {
  cfg = config;
  // All JSON-RPC goes through the platform server (/rpc), which forwards to Ganache.
  provider = new ethers.JsonRpcProvider(location.origin + config.rpc, config.chainId, { staticNetwork: true, pollingInterval: 1000 });
  for (const name of ["PortunusCoin", "SentientNodes"]) {
    ifaces[name] = new ethers.Interface(config.abis[name]);
    contracts[name] = new ethers.Contract(config.contracts[name], config.abis[name], provider);
  }
}
export const getProvider = () => provider;
export const contract = (name) => contracts[name];
export const blockNumber = () => provider.getBlockNumber();

export function contractNameOf(address) {
  if (!address) return null;
  const a = address.toLowerCase();
  for (const [name, addr] of Object.entries(cfg.contracts)) if (addr.toLowerCase() === a) return name;
  for (const [addr, name] of Object.entries(cfg.knownContracts || {})) if (addr.toLowerCase() === a) return name;
  return null;
}

// ------------------------------------------------------------------ IPFS metadata (via the local gateway)
export async function metadata(uri) {
  if (!uri || !uri.startsWith("ipfs://")) return null;
  if (metaCache.has(uri)) return metaCache.get(uri);
  try {
    const r = await fetch(ipfsToUrl(uri));
    if (!r.ok) return null;
    const json = await r.json();
    metaCache.set(uri, json);
    return json;
  } catch {
    return null;
  }
}

async function blockTime(n) {
  if (!blockTimes.has(n)) blockTimes.set(n, (await provider.getBlock(n)).timestamp);
  return blockTimes.get(n);
}
async function withTimes(events, map) {
  const out = [];
  for (const e of events) out.push({ block: e.blockNumber, tx: e.transactionHash, time: await blockTime(e.blockNumber), ...map(e.args) });
  return out;
}

// ------------------------------------------------------------------ snapshot of everything the views need
export async function loadSnapshot(store) {
  const ptc = contracts.PortunusCoin, sn = contracts.SentientNodes;
  const me = store.account;
  const latest = await provider.getBlock("latest");
  const [totalSupply, reserve, faucetAmount, faucetCooldown, ptcOwner, minted, mintPrice, maxSupply, treasury, oracle, snOwner] =
    await Promise.all([ptc.totalSupply(), ptc.faucetReserve(), ptc.faucetAmount(), ptc.faucetCooldown(), ptc.owner(),
      sn.totalMinted(), sn.mintPrice(), sn.MAX_SUPPLY(), sn.treasury(), sn.aiOracle(), sn.owner()]);

  const tokens = await Promise.all(Array.from({ length: Number(minted) }, (_, i) => i + 1).map(async (id) => {
    const [owner, uri] = await Promise.all([sn.ownerOf(id), sn.tokenURI(id)]);
    return { id, owner, uri, metadata: await metadata(uri) };
  }));

  const people = store.people.map((p) => p.address);
  const balanceAddrs = [...new Set([...people, treasury, me].filter(Boolean).map((a) => ethers.getAddress(a)))];
  const [balanceList, nextList, verifiedList, mine] = await Promise.all([
    Promise.all(balanceAddrs.map((a) => ptc.balanceOf(a))),
    Promise.all(people.map((a) => ptc.nextClaimTime(a))),
    Promise.all(people.map((a) => ptc.isVerifiedStudent(a))),
    me ? Promise.all([provider.getBalance(me), ptc.allowance(me, cfg.contracts.SentientNodes), ptc.nextClaimTime(me), ptc.balanceOf(me)])
      : Promise.resolve([0n, 0n, 0n, 0n]),
  ]);
  const balances = new Map(balanceAddrs.map((a, i) => [a.toLowerCase(), balanceList[i]]));
  const nextClaim = new Map(people.map((a, i) => [a.toLowerCase(), Number(nextList[i])]));
  const verified = new Map(people.map((a, i) => [a.toLowerCase(), verifiedList[i]]));

  const to = latest.number;
  const fromBlock = Math.max(0, to - 2000);
  const [claimsRaw, rewardsRaw, mintsRaw, evolveRaw] = await Promise.all([
    ptc.queryFilter(ptc.filters.FaucetClaimed(), fromBlock, to), ptc.queryFilter(ptc.filters.StudentRewarded(), fromBlock, to),
    sn.queryFilter(sn.filters.NodeMinted(), fromBlock, to), sn.queryFilter(sn.filters.NodeEvolved(), fromBlock, to)]);
  const events = {
    claims: await withTimes(claimsRaw, (a) => ({ address: a.claimer, amount: a.amount })),
    rewards: await withTimes(rewardsRaw, (a) => ({ address: a.student, amount: a.amount, reason: a.reason })),
    mints: await withTimes(mintsRaw, (a) => ({ address: a.minter, tokenId: Number(a.tokenId), uri: a.metadataURI, price: a.pricePaid })),
    evolutions: await withTimes(evolveRaw, (a) => ({ tokenId: Number(a.tokenId), uri: a.newMetadataURI })),
  };
  const usedUris = new Set([...events.mints.map((e) => e.uri), ...events.evolutions.map((e) => e.uri)]);

  return {
    block: latest.number, time: latest.timestamp,
    ptc: { totalSupply, reserve, faucetAmount, faucetCooldown: Number(faucetCooldown), owner: ptcOwner },
    sn: { minted: Number(minted), mintPrice, maxSupply: Number(maxSupply), treasury, oracle, owner: snOwner },
    balances, nextClaim, verified, tokens, events, usedUris,
    me: { eth: mine[0], allowance: mine[1], nextClaim: Number(mine[2]), ptc: mine[3] },
  };
}

// ------------------------------------------------------------------ errors
const MESSAGES = {
  SoulboundToken: () => ({ title: "Badge non-transferable", detail: "SentientNodes academic badges are soulbound and cannot be transferred or sold." }),
  InvalidFaucetSettings: () => ({ title: "Invalid settings", detail: "Faucet amount or cooldown duration is out of allowed administrative bounds." }),
  FaucetCooldownActive: (a) => ({ title: "Faucet already claimed", detail: `You can claim again at ${new Date(Number(a.nextClaimAt) * 1000).toLocaleString()}.` }),
  InsufficientReserve: (a) => ({ title: "Reserve too low", detail: `Only ${fmtPTC(a.available)} PTC left in the reserve (requested ${fmtPTC(a.requested)} PTC).` }),
  OwnableUnauthorizedAccount: () => ({ title: "Admin only", detail: "Only the University Admin (owner of the contracts) can do this." }),
  NotAuthorized: () => ({ title: "Not authorised", detail: "Only the AI Oracle or the University Admin can evolve a badge." }),
  InvalidMetadataURI: () => ({ title: "Invalid metadata URI", detail: "Badges only accept content-addressed ipfs:// URIs." }),
  StudentNotVerified: () => ({ title: "Student wallet not verified", detail: "Ask the university administrator to verify this wallet before claiming PTC or minting a badge." }),
  InvalidSignature: () => ({ title: "Invalid mint authorization", detail: "The university oracle signature is invalid for this wallet or artwork." }),
  SignatureExpired: () => ({ title: "Mint authorization expired", detail: "Request a fresh university authorization and try again." }),
  MetadataAlreadyUsed: () => ({ title: "Artwork already used", detail: "Each approved metadata URI can be minted only once." }),
  MaxSupplyReached: () => ({ title: "Collection complete", detail: "All 1,000 SentientNodes badges have been minted." }),
  ERC20InsufficientAllowance: (a) => ({ title: "Approval needed", detail: `Approve ${fmtPTC(a.needed)} PTC for SentientNodes first (current allowance ${fmtPTC(a.allowance)} PTC).` }),
  ERC20InsufficientBalance: (a) => ({ title: "Not enough PTC", detail: `Balance ${fmtPTC(a.balance)} PTC, needed ${fmtPTC(a.needed)} PTC. Claim the faucet or earn a reward first.` }),
  ERC721NonexistentToken: (a) => ({ title: "Unknown badge", detail: `Badge #${a.tokenId} does not exist.` }),
  ReentrancyGuardReentrantCall: () => ({ title: "Reentrancy blocked", detail: "The contract rejected a nested call." }),
  ZeroAddress: () => ({ title: "Invalid address", detail: "The zero address is not allowed." }),
  ERC20InvalidReceiver: () => ({ title: "Invalid receiver", detail: "Tokens cannot be sent to the zero address." }),
};

export function decodeRevert(e) {
  const raw = e?.info?.error ?? e?.error ?? e;
  const candidates = [raw?.data, raw?.data?.result, raw?.data?.data, e?.data, raw?.error?.data];
  const data = candidates.find((d) => typeof d === "string" && /^0x[0-9a-fA-F]{8,}$/.test(d));
  if (!data) return null;
  for (const iface of Object.values(ifaces)) {
    try { const d = iface.parseError(data); if (d) return d; } catch {}
  }
  return null;
}

export function friendly(e) {
  if (e?.code === "ACTION_REJECTED" || e?.info?.error?.code === 4001) return Object.assign(new Error("Request rejected in the wallet."), { title: "Rejected" });
  const d = decodeRevert(e);
  if (d && MESSAGES[d.name]) return Object.assign(new Error(MESSAGES[d.name](d.args).detail), MESSAGES[d.name](d.args), { errorName: d.name });
  if (d) return Object.assign(new Error(d.name), { title: "Transaction would revert", detail: `${d.name}(${d.args.join(", ")})` });
  const msg = e?.info?.error?.message || e?.error?.message || e?.shortMessage || e?.message || String(e);
  return Object.assign(new Error(msg), { title: "Transaction failed", detail: msg });
}

// ------------------------------------------------------------------ transactions
async function signerFor(store) {
  if (store.mode === "metamask") return new ethers.BrowserProvider(window.ethereum).getSigner();
  // Demo mode: Ganache's accounts are unlocked, so eth_sendTransaction can be sent "from" them.
  return provider.getSigner(store.account);
}

export async function transact(store, name, method, args) {
  const from = store.account;
  const to = cfg.contracts[name];
  const data = ifaces[name].encodeFunctionData(method, args);
  // Dry run first: Ganache returns the revert data (custom error) for eth_call but not for eth_estimateGas.
  try { await provider.send("eth_call", [{ from, to, data }, "latest"]); } catch (e) { throw friendly(e); }
  let gas;
  try { gas = await provider.estimateGas({ from, to, data }); } catch (e) { throw friendly(e); }
  let tx;
  try { tx = await (await signerFor(store)).sendTransaction({ to, data, gasLimit: (gas * 12n) / 10n }); } catch (e) { throw friendly(e); }
  const rc = await tx.wait();
  if (rc.status !== 1) throw Object.assign(new Error("The transaction was mined but reverted."), { title: "Transaction reverted" });
  return rc;
}

export async function signMessage(store, message) {
  return (await signerFor(store)).signMessage(message);
}

// ------------------------------------------------------------------ explorer
function decodeCall(to, data, value) {
  const name = contractNameOf(to);
  if (!ifaces[name]) return null;
  try { return ifaces[name].parseTransaction({ data, value }); } catch { return null; }
}
function decodeLog(log) {
  const name = contractNameOf(log.address);
  if (!ifaces[name]) return null;
  try { const p = ifaces[name].parseLog(log); return p ? { contract: name, name: p.name, args: p.args, fragment: p.fragment } : null; } catch { return null; }
}
export async function recentTransactions(count = 40) {
  const latest = await provider.getBlockNumber();
  const rows = [];
  for (let n = latest; n >= Math.max(1, latest - count + 1); n--) {
    const block = await provider.getBlock(n, true);
    for (const tx of block.prefetchedTransactions) {
      const rc = await provider.getTransactionReceipt(tx.hash);
      const call = tx.to ? decodeCall(tx.to, tx.data, tx.value) : null;
      rows.push({
        block: n, time: block.timestamp, hash: tx.hash, from: tx.from, to: tx.to, created: rc.contractAddress,
        action: !tx.to ? "contract creation" : call ? call.name : tx.data === "0x" ? "ETH transfer" : tx.data.slice(0, 10),
        call, gasUsed: rc.gasUsed, status: rc.status, logs: rc.logs.map(decodeLog).filter(Boolean), value: tx.value,
      });
    }
  }
  return rows;
}
