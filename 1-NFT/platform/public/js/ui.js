// Shared UI toolkit: element builders, icons, formatters, toasts, modals and small components.
const { ethers } = window;

// ------------------------------------------------------------------ element builders
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  applyProps(el, props);
  append(el, kids);
  return el;
}
const SVG_NS = "http://www.w3.org/2000/svg";
export function s(tag, props, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, props, true);
  append(el, kids);
  return el;
}
function applyProps(el, props, svg = false) {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") svg ? el.setAttribute("class", v) : (el.className = v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "value" && !svg) el.value = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
}
function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const fill = (node, ...kids) => { node.replaceChildren(); append(node, kids); return node; };

// ------------------------------------------------------------------ icons (24×24 stroke icons)
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  sparkles: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
  hexagon: '<path d="M12 2.5 20.5 7.3v9.4L12 21.5 3.5 16.7V7.3z"/><path d="M12 8.5v7M8.5 12h7"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 8"/>',
  trophy: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  coins: '<circle cx="9" cy="9" r="6"/><path d="M15.5 9.2A6 6 0 1 1 9.2 15.5"/><path d="M9 6.5v5M7 8.2h3.2a1.2 1.2 0 0 1 0 2.4H7"/>',
  droplet: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13"/><path d="M12 8C10.5 4 7 3.5 7 6s3 2 5 2zm0 0c1.5-4 5-4.5 5-2s-3 2-5 2z"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2M6 6l9-3 2 3"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="16" cy="16" r="1.3"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  cube: '<path d="M12 2.5 21 7.5v9L12 21.5 3 16.5v-9z"/><path d="m3 7.5 9 5 9-5M12 12.5v9"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
};
export function icon(name, size = 18, cls = "") {
  return h("span", { class: `ico ${cls}`, "aria-hidden": "true",
    html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>` });
}

// ------------------------------------------------------------------ formatting
export function fmtPTC(wei, dp = 2) {
  const n = Number(ethers.formatUnits(wei ?? 0n, 18));
  return n.toLocaleString("en-US", { maximumFractionDigits: dp });
}
export const fmtNum = (n) => Number(n ?? 0).toLocaleString("en-US");
export const short = (a, n = 4) => (a ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : "");
export function timeAgo(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export function duration(sec) {
  sec = Math.max(0, Math.round(sec));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const p = (x) => String(x).padStart(2, "0");
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}
export const dateTime = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : "");
export const ipfsToUrl = (uri) => (uri && uri.startsWith("ipfs://") ? `/ipfs/${uri.slice(7)}` : uri || "");
export const cidOf = (uri) => (uri && uri.startsWith("ipfs://") ? uri.slice(7) : uri || "");
export const trait = (meta, key) => meta?.attributes?.find((a) => a.trait_type === key)?.value;
export const badgeTitle = (meta) => (meta?.name || "Untitled").replace(/^SentientNode #\d+\s*-\s*/, "");

// ------------------------------------------------------------------ small components
export function copyBtn(text, label = "Copy") {
  const btn = h("button", { class: "icon-btn", title: label, "aria-label": label, type: "button" }, icon("copy", 15));
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(text); } catch {}
    btn.replaceChildren(icon("check", 15));
    setTimeout(() => btn.replaceChildren(icon("copy", 15)), 1200);
  });
  return btn;
}
export function addr(address, name) {
  return h("span", { class: "addr" }, name ? h("b", null, name) : null, h("code", null, short(address)), copyBtn(address, "Copy address"));
}
const ROLE_LABEL = { admin: "University admin", oracle: "AI oracle", student: "Student" };
export const rolePill = (role) => h("span", { class: `pill role-${role}` }, ROLE_LABEL[role] || role);
export function avatar(name, role, size = 36) {
  const initials = (name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return h("span", { class: `avatar role-${role}`, style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.38)}px` } }, initials);
}
export function statTile({ label, value, sub, ic }) {
  return h("div", { class: "stat" },
    h("div", { class: "stat-label" }, ic ? icon(ic, 15) : null, label),
    h("div", { class: "stat-value" }, value),
    sub ? h("div", { class: "stat-sub" }, sub) : null);
}
export function meter({ value, max, label, note }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return h("div", { class: "meter", role: "meter", "aria-valuemin": "0", "aria-valuemax": String(max), "aria-valuenow": String(value), "aria-label": label },
    h("div", { class: "meter-track" }, h("div", { class: "meter-fill", style: { width: `${Math.max(pct, value > 0 ? 1.5 : 0)}%` } })),
    note ? h("div", { class: "meter-note" }, note) : null);
}
export function emptyState({ ic = "info", title, text, action }) {
  return h("div", { class: "empty" }, icon(ic, 28), h("b", null, title), text ? h("p", null, text) : null, action || null);
}
export function callout(kind, title, text, action) {
  const ic = { info: "info", warn: "alert", good: "check", bad: "alert" }[kind] || "info";
  return h("div", { class: `callout callout-${kind}` }, icon(ic, 18), h("div", null, h("b", null, title), text ? h("p", null, text) : null, action || null));
}
export function levelPill(level) {
  const rarity = { 1: "Rare", 2: "Epic", 3: "Legendary" }[level] || "";
  return h("span", { class: `pill lv lv${level}` }, `Level ${level} · ${rarity}`);
}
export function badgeCard({ id, metadata, ownerName, onClick, action, selected }) {
  const level = Number(trait(metadata, "Evolution Level") || 1);
  return h("article", { class: `nft lv${level}${selected ? " selected" : ""}`, tabindex: "0", onClick, onKeydown: (e) => { if (e.key === "Enter") onClick?.(e); } },
    h("div", { class: "nft-img" }, h("img", { src: ipfsToUrl(metadata?.image), alt: metadata?.name || "badge", loading: "lazy" }),
      id ? h("span", { class: "nft-id" }, `#${id}`) : null),
    h("div", { class: "nft-meta" },
      h("div", { class: "nft-name" }, badgeTitle(metadata)),
      h("div", { class: "nft-sub" }, `${trait(metadata, "Node Class") || "?"} · ${trait(metadata, "Core Color") || "?"}`),
      h("div", { class: "nft-foot" }, levelPill(level), ownerName ? h("span", { class: "nft-owner" }, ownerName) : null),
      action || null));
}

// ------------------------------------------------------------------ toasts
export function toast({ kind = "info", title, body, timeout = 5000, sticky = false }) {
  const root = $("#toasts");
  const ic = { pending: "clock", success: "check", error: "alert", info: "info" };
  const el = h("div", { class: `toast toast-${kind}`, role: kind === "error" ? "alert" : "status" });
  let timer;
  const render = (o) => {
    el.className = `toast toast-${o.kind}`;
    fill(el, h("span", { class: "toast-ic" }, o.kind === "pending" ? h("span", { class: "spinner" }) : icon(ic[o.kind] || "info", 18)),
      h("div", { class: "toast-text" }, h("b", null, o.title), o.body ? h("p", null, o.body) : null),
      h("button", { class: "icon-btn", "aria-label": "Dismiss", onClick: close }, icon("x", 14)));
    clearTimeout(timer);
    if (!o.sticky) timer = setTimeout(close, o.timeout || 5000);
  };
  const close = () => { el.classList.add("leaving"); setTimeout(() => el.remove(), 200); };
  render({ kind, title, body, timeout, sticky });
  root.append(el);
  return { update: (o) => render({ timeout: 6000, sticky: false, ...o }), close };
}

// ------------------------------------------------------------------ modal
export function modal({ title, body, wide = false }) {
  const root = $("#modal-root");
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const overlay = h("div", { class: "overlay", onClick: (e) => { if (e.target === overlay) close(); } },
    h("div", { class: `dialog${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "dialog-head" }, h("h3", null, title), h("button", { class: "icon-btn", "aria-label": "Close", onClick: close }, icon("x", 16))),
      h("div", { class: "dialog-body" }, body)));
  document.addEventListener("keydown", onKey);
  root.append(overlay);
  return { close };
}

export function kv(rows) {
  return h("dl", { class: "kv" }, rows.filter(Boolean).map(([k, v]) => [h("dt", null, k), h("dd", null, v)]));
}
