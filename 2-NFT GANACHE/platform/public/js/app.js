// App shell: boot, routing, live polling, account switching and the shared transaction runner.
import * as chain from "./chain.js";
import * as ui from "./ui.js";
import dashboard from "./views/dashboard.js";
import mint from "./views/mint.js";
import studio from "./views/studio.js";
import gallery from "./views/gallery.js";
import rewards from "./views/rewards.js";
import admin from "./views/admin.js";
import explorer from "./views/explorer.js";

const { h, icon } = ui;
const { ethers } = window;
const VIEWS = [dashboard, mint, studio, gallery, rewards, admin, explorer];

const store = { config: null, people: [], account: null, mode: "ganache", snap: null, block: -1, online: false, artworks: [], adminSession: null };
let current = null, cleanup = null, loading = false, lastHash = "";

// ------------------------------------------------------------------ helpers shared with the views
const lower = (a) => (a || "").toLowerCase();
function person(address) { return store.people.find((p) => lower(p.address) === lower(address)); }
function nameOf(address) {
  if (!address) return "";
  if (address === ethers.ZeroAddress) return "Mint (zero address)";
  return person(address)?.name || chain.contractNameOf(address) || ui.short(address);
}
function roleOf(address) {
  const s = store.snap;
  if (!s || !address) return "student";
  if (lower(address) === lower(s.ptc.owner)) return "admin";
  if (lower(address) === lower(s.sn.oracle)) return "oracle";
  return "student";
}
const me = () => ({ address: store.account, name: nameOf(store.account), role: roleOf(store.account) });
const students = () => store.people.filter((p) => roleOf(p.address) === "student");

async function loadArtworks() {
  try { store.artworks = await (await fetch("/api/artworks")).json(); } catch { store.artworks = []; }
  return store.artworks;
}
async function reloadPeople() {
  store.people = await (await fetch("/api/people")).json();
  return store.people;
}
async function adminFetch(path, options = {}) {
  if (!store.adminSession || store.adminSession.expiresAt <= Date.now() + 5_000) {
    const c = await fetch("/api/admin/challenge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: store.account }) });
    const challenge = await c.json();
    if (!c.ok) throw new Error(challenge.error || "Administrator authentication failed");
    const signature = await chain.signMessage(store, challenge.message);
    const s = await fetch("/api/admin/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: store.account, signature }) });
    const session = await s.json();
    if (!s.ok) throw new Error(session.error || "Administrator authentication failed");
    store.adminSession = session;
  }
  const headers = new Headers(options.headers || {});
  headers.set("authorization", `Bearer ${store.adminSession.token}`);
  return fetch(path, { ...options, headers });
}

async function runTx(label, contractName, method, args, { onSuccess } = {}) {
  const t = ui.toast({ kind: "pending", title: label, body: "Checking the call, then sending the transaction…", sticky: true });
  try {
    const rc = await chain.transact(store, contractName, method, args);
    t.update({ kind: "success", title: label, body: `Confirmed in block #${rc.blockNumber} · ${Number(rc.gasUsed).toLocaleString("en-US")} gas` });
    await refresh(true);
    onSuccess?.(rc);
    return rc;
  } catch (e) {
    t.update({ kind: "error", title: e.title || "Transaction failed", body: e.detail || e.message, timeout: 9000 });
    return null;
  }
}

const ctx = {
  store, chain, ui,
  navigate: (hash) => { location.hash = hash; },
  refresh: () => refresh(true),
  tx: runTx, nameOf, roleOf, person, me, students, loadArtworks, reloadPeople, adminFetch,
};

const NAV_LABELS_AR = {
  dashboard: "لوحة التحكم",
  mint: "سك شارة",
  studio: "استوديو الذكاء الاصطناعي",
  gallery: "معرض الشارات",
  rewards: "المكافآت والصدارة",
  admin: "الإدارة الجامعية",
  explorer: "المستكشف"
};

function isArabic() {
  return document.documentElement.dir === "rtl";
}

function applyLanguage(lang) {
  const isAr = lang === "ar";
  document.documentElement.dir = isAr ? "rtl" : "ltr";
  document.documentElement.lang = isAr ? "ar" : "en";
  localStorage.setItem("portunus.lang", lang);
  const label = document.getElementById("lang-label");
  if (label) label.textContent = isAr ? "English" : "العربية";
  renderNav();
  if (current) {
    const titleText = isAr ? (NAV_LABELS_AR[current.id] || current.title) : current.title;
    document.getElementById("page-title").replaceChildren(icon(current.icon, 20), h("span", null, titleText));
  }
}

function setupLanguageToggle() {
  const saved = localStorage.getItem("portunus.lang") || "en";
  applyLanguage(saved);
  document.getElementById("btn-lang")?.addEventListener("click", () => {
    const next = isArabic() ? "en" : "ar";
    applyLanguage(next);
  });
}

// ------------------------------------------------------------------ shell rendering
function renderNav() {
  const nav = document.getElementById("nav");
  const isAr = isArabic();
  ui.fill(nav, VIEWS.map((v) => {
    const text = isAr ? (NAV_LABELS_AR[v.id] || v.title) : v.title;
    return h("a", { href: `#/${v.id}`, class: "nav-item", dataset: { view: v.id } }, icon(v.icon, 18), h("span", null, text));
  }));
}
function markNav(id) {
  document.querySelectorAll(".nav-item").forEach((a) => a.classList.toggle("active", a.dataset.view === id));
}

function renderHeader() {
  const s = store.snap;
  ui.fill(document.getElementById("net"),
    h("span", { class: `net-pill ${store.online ? "online" : "offline"}`, title: store.config?.ganacheRpc },
      h("span", { class: "dot" }), store.online ? `Ganache · chain ${store.config.chainId} · block #${s?.block ?? "…"}` : "Ganache offline"));
  const m = me();
  const acct = document.getElementById("account");
  const btn = h("button", { class: "acct-btn", "aria-haspopup": "true", onClick: (e) => { e.stopPropagation(); toggleMenu(); } },
    ui.avatar(m.name, m.role, 32),
    h("span", { class: "acct-text" }, h("b", null, m.name || "Select account"), h("small", null, s ? `${ui.fmtPTC(s.me.ptc)} PTC · ${store.mode === "metamask" ? "MetaMask" : "Ganache demo"}` : "")),
    icon("chevron", 16));
  ui.fill(acct, btn, h("div", { class: "acct-menu", id: "acct-menu", hidden: true }));
}

function toggleMenu(force) {
  const menu = document.getElementById("acct-menu");
  if (!menu) return;
  const open = force ?? menu.hidden;
  menu.hidden = !open;
  if (!open) return;
  const s = store.snap;
  ui.fill(menu,
    h("div", { class: "menu-title" }, "Ganache demo accounts"),
    store.people.map((p) => {
      const role = roleOf(p.address);
      const bal = s?.balances.get(lower(p.address));
      return h("button", { class: `menu-item${lower(p.address) === lower(store.account) && store.mode === "ganache" ? " current" : ""}`,
        onClick: () => { toggleMenu(false); switchAccount(p.address, "ganache"); } },
        ui.avatar(p.name, role, 28),
        h("span", { class: "menu-text" }, h("b", null, p.name), h("small", null, `${ui.short(p.address)}${bal != null ? ` · ${ui.fmtPTC(bal)} PTC` : ""}`)),
        ui.rolePill(role));
    }),
    h("div", { class: "menu-sep" }),
    h("button", { class: "menu-item", onClick: () => { toggleMenu(false); connectMetaMask(); } }, icon("wallet", 20), h("span", { class: "menu-text" }, h("b", null, "Connect MetaMask"), h("small", null, "Use your own wallet on the Ganache network"))));
}
document.addEventListener("click", () => toggleMenu(false));

function renderBanner() {
  const b = document.getElementById("banner");
  if (store.online) return ui.fill(b);
  ui.fill(b, ui.callout("bad", "Ganache is not reachable",
    `The platform needs the PortunusCOIN-SentientNodes workspace running in Ganache (${store.config?.ganacheRpc || "http://127.0.0.1:7545"}). Start it and this page reconnects automatically.`));
}

// ------------------------------------------------------------------ accounts
function switchAccount(address, mode) {
  store.account = ethers.getAddress(address);
  store.mode = mode;
  store.adminSession = null;
  try { localStorage.setItem("portunus.account", JSON.stringify({ address: store.account, mode })); } catch {}
  refresh(true).then(() => route(true));
}
async function connectMetaMask() {
  if (!window.ethereum) {
    ui.toast({ kind: "error", title: "MetaMask not found", body: "Install MetaMask, or keep using the Ganache demo accounts (no wallet needed)." });
    return;
  }
  try {
    await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x" + store.config.chainId.toString(16),
      chainName: "Ganache · PortunusCOIN", rpcUrls: [store.config.ganacheRpc], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 } }] });
  } catch {}
  try {
    const [a] = await window.ethereum.request({ method: "eth_requestAccounts" });
    if (a) switchAccount(a, "metamask");
    window.ethereum.on?.("accountsChanged", (list) => list[0] && switchAccount(list[0], "metamask"));
  } catch (e) {
    ui.toast({ kind: "error", title: "MetaMask", body: e.message });
  }
}

// ------------------------------------------------------------------ routing & polling
function parseHash() {
  const [path, query] = (location.hash.replace(/^#\/?/, "") || "dashboard").split("?");
  return { id: path || "dashboard", params: new URLSearchParams(query || "") };
}
function route(force = false) {
  if (!force && location.hash === lastHash) return;
  lastHash = location.hash;
  const { id, params } = parseHash();
  const view = VIEWS.find((v) => v.id === id) || dashboard;
  try { cleanup?.(); } catch {}
  current = view;
  markNav(view.id);
  const isAr = isArabic();
  const titleText = isAr ? (NAV_LABELS_AR[view.id] || view.title) : view.title;
  document.getElementById("page-title").replaceChildren(icon(view.icon, 20), h("span", null, titleText));
  const root = document.getElementById("view");
  root.replaceChildren();
  root.scrollTop = 0;
  cleanup = view.render(root, ctx, params) || null;
  if (store.snap) view.refresh?.(ctx);
}

async function refresh(force = false) {
  if (loading) return;
  loading = true;
  try {
    const n = await chain.blockNumber();
    const wasOffline = !store.online;
    store.online = true;
    if (force || wasOffline || n !== store.block) {
      store.snap = await chain.loadSnapshot(store);
      store.block = store.snap.block;
      renderHeader();
      renderBanner();
      current?.refresh?.(ctx);
    }
  } catch (e) {
    if (store.online) console.warn("chain refresh failed", e);
    store.online = false;
    renderHeader();
    renderBanner();
  } finally {
    loading = false;
  }
}

async function boot() {
  store.config = await (await fetch("/api/config")).json();
  chain.init(store.config);
  await reloadPeople();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("portunus.account") || "null"); } catch {}
  const fallback = store.people.find((p) => p.name === "Mahir Mohamed") || store.people[1] || store.people[0];
  if (saved?.mode === "ganache" && person(saved.address)) store.account = ethers.getAddress(saved.address);
  else store.account = fallback ? ethers.getAddress(fallback.address) : null;
  setupLanguageToggle();
  renderNav();
  renderHeader();
  await Promise.all([refresh(true), loadArtworks()]);
  window.addEventListener("hashchange", () => route());
  route(true);
  setInterval(() => refresh(false), 1500);
}

boot().catch((e) => {
  console.error(e);
  ui.fill(document.getElementById("view"), ui.callout("bad", "The platform could not start", String(e.message || e)));
});
