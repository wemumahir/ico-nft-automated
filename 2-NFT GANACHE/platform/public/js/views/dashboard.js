// Dashboard: who am I, what do I own, what can I do next.
import { h, icon, fill, fmtPTC, fmtNum, timeAgo, duration, statTile, avatar, rolePill, addr, badgeCard, emptyState, ipfsToUrl, badgeTitle, trait } from "../ui.js";
import { openBadge } from "./gallery.js";

let st = null;
const lower = (a) => (a || "").toLowerCase();

const ROLE_TEXT = {
  student: "Claim PTC from the daily faucet, earn merit rewards from the university and spend them on AI-generated SentientNodes badges.",
  admin: "You own both contracts: reward students with PTC (with an on-chain reason), set the mint price, the faucet and the AI oracle.",
  oracle: "You are the AI oracle: regenerate a badge's artwork with the AI pipeline when its owner earns a new achievement, then evolve it on-chain.",
};

function earned(snap, address) {
  const a = lower(address);
  const faucet = snap.events.claims.filter((e) => lower(e.address) === a).reduce((s, e) => s + e.amount, 0n);
  const merit = snap.events.rewards.filter((e) => lower(e.address) === a).reduce((s, e) => s + e.amount, 0n);
  return { faucet, merit, total: faucet + merit };
}

export default {
  id: "dashboard",
  title: "Dashboard",
  icon: "home",
  render(root, ctx) {
    st = {};
    root.append(
      st.hero = h("section", { class: "hero card" }),
      st.kpis = h("div", { class: "kpi-row" }),
      h("div", { class: "grid-2" },
        st.faucet = h("section", { class: "card faucet" }),
        h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("activity", 18), "My activity")), st.activity = h("div", { class: "feed" }))),
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h3", null, icon("hexagon", 18), "My badges"), h("a", { class: "link", href: "#/gallery" }, "Open gallery ", icon("arrowRight", 14))),
        st.badges = h("div", { class: "badge-grid" })),
    );
    const timer = setInterval(() => updateCountdown(ctx), 1000);
    return () => clearInterval(timer);
  },
  refresh(ctx) {
    if (!st) return;
    const snap = ctx.store.snap;
    const m = ctx.me();

    const actions = {
      student: [h("a", { class: "btn primary", href: "#/mint" }, icon("hexagon", 16), "Mint a badge"), h("a", { class: "btn", href: "#/studio" }, icon("sparkles", 16), "AI Studio")],
      admin: [h("a", { class: "btn primary", href: "#/admin" }, icon("gift", 16), "Reward a student"), h("a", { class: "btn", href: "#/rewards" }, icon("trophy", 16), "Leaderboard")],
      oracle: [h("a", { class: "btn primary", href: "#/studio?mode=evolve" }, icon("layers", 16), "Evolve a badge"), h("a", { class: "btn", href: "#/gallery" }, icon("image", 16), "Gallery")],
    }[m.role];
    fill(st.hero,
      h("div", { class: "hero-id" }, avatar(m.name, m.role, 56),
        h("div", null, h("div", { class: "hero-line" }, h("h2", null, `Welcome, ${m.name}`), rolePill(m.role)), addr(m.address), h("p", { class: "muted" }, ROLE_TEXT[m.role]))),
      h("div", { class: "hero-actions" }, actions));

    const mine = snap.tokens.filter((t) => lower(t.owner) === lower(m.address));
    if (m.role === "student") {
      const ranking = ctx.students().map((p) => ({ p, e: earned(snap, p.address).total })).sort((a, b) => (b.e > a.e ? 1 : b.e < a.e ? -1 : 0));
      const rank = ranking.findIndex((r) => lower(r.p.address) === lower(m.address)) + 1;
      const e = earned(snap, m.address);
      fill(st.kpis,
        statTile({ ic: "coins", label: "PTC balance", value: fmtPTC(snap.me.ptc), sub: "spendable on badges" }),
        statTile({ ic: "gift", label: "Total earned", value: `${fmtPTC(e.total)} PTC`, sub: `${fmtPTC(e.faucet)} faucet · ${fmtPTC(e.merit)} merit` }),
        statTile({ ic: "hexagon", label: "Badges owned", value: fmtNum(mine.length), sub: `of ${fmtNum(snap.sn.minted)} minted` }),
        statTile({ ic: "trophy", label: "Leaderboard rank", value: e.total > 0n ? `#${rank}` : "—", sub: `among ${ranking.length} students` }));
    } else if (m.role === "admin") {
      const rewarded = new Set(snap.events.rewards.map((r) => lower(r.address)));
      const merit = snap.events.rewards.reduce((s, r) => s + r.amount, 0n);
      fill(st.kpis,
        statTile({ ic: "droplet", label: "Reward reserve", value: `${fmtPTC(snap.ptc.reserve, 0)} PTC`, sub: "faucet + merit rewards" }),
        statTile({ ic: "coins", label: "Treasury", value: `${fmtPTC(snap.balances.get(lower(snap.sn.treasury)) ?? 0n, 0)} PTC`, sub: ctx.nameOf(snap.sn.treasury) }),
        statTile({ ic: "gift", label: "Merit rewards given", value: `${fmtPTC(merit)} PTC`, sub: `${snap.events.rewards.length} rewards · ${rewarded.size} students` }),
        statTile({ ic: "hexagon", label: "Badges minted", value: `${fmtNum(snap.sn.minted)} / ${fmtNum(snap.sn.maxSupply)}`, sub: `mint price ${fmtPTC(snap.sn.mintPrice)} PTC` }));
    } else {
      fill(st.kpis,
        statTile({ ic: "layers", label: "Badges evolved", value: fmtNum(new Set(snap.events.evolutions.map((e) => e.tokenId)).size), sub: `${snap.events.evolutions.length} evolutions in total` }),
        statTile({ ic: "hexagon", label: "Badges minted", value: fmtNum(snap.sn.minted), sub: "can be evolved" }),
        statTile({ ic: "cpu", label: "AI model", value: "SD-Turbo", sub: "4 steps · local CPU" }),
        statTile({ ic: "coins", label: "PTC balance", value: fmtPTC(snap.me.ptc), sub: "" }));
    }

    // Faucet card
    st.cooldownEnds = snap.me.nextClaim;
    fill(st.faucet,
      h("div", { class: "card-head" }, h("h3", null, icon("droplet", 18), "Daily faucet")),
      h("div", { class: "faucet-amount" }, h("b", null, fmtPTC(snap.ptc.faucetAmount)), " PTC"),
      h("p", { class: "muted" }, `One claim per address every ${Math.round(snap.ptc.faucetCooldown / 3600)} h. The faucet transfers from the fixed reserve (${fmtPTC(snap.ptc.reserve, 0)} PTC left); it never mints new tokens.`),
      st.countdown = h("div", { class: "countdown" }),
      st.claimBtn = h("button", { class: "btn primary wide", onClick: () => ctx.tx(`Claim ${fmtPTC(snap.ptc.faucetAmount)} PTC`, "PortunusCoin", "claimFaucet", []) }, icon("droplet", 16), `Claim ${fmtPTC(snap.ptc.faucetAmount)} PTC`));
    updateCountdown(ctx);

    // Activity feed
    const a = lower(m.address);
    const myTokenIds = new Set(mine.map((t) => t.id));
    const items = [
      ...snap.events.claims.filter((e) => lower(e.address) === a).map((e) => ({ ...e, ic: "droplet", text: `Claimed ${fmtPTC(e.amount)} PTC from the faucet` })),
      ...snap.events.rewards.filter((e) => lower(e.address) === a).map((e) => ({ ...e, ic: "gift", text: `Merit reward +${fmtPTC(e.amount)} PTC — “${e.reason}”` })),
      ...snap.events.mints.filter((e) => lower(e.address) === a).map((e) => ({ ...e, ic: "hexagon", text: `Minted badge #${e.tokenId} for ${fmtPTC(e.price)} PTC` })),
      ...snap.events.evolutions.filter((e) => myTokenIds.has(e.tokenId)).map((e) => ({ ...e, ic: "layers", text: `Badge #${e.tokenId} evolved by the AI oracle` })),
    ];
    if (m.role === "admin") items.push(...snap.events.rewards.map((e) => ({ ...e, ic: "gift", text: `Rewarded ${ctx.nameOf(e.address)} +${fmtPTC(e.amount)} PTC — “${e.reason}”` })));
    if (m.role === "oracle") items.push(...snap.events.evolutions.map((e) => ({ ...e, ic: "layers", text: `Evolved badge #${e.tokenId}` })));
    const seen = new Set();
    const feed = items.filter((i) => { const k = i.tx + i.text; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((x, y) => y.block - x.block).slice(0, 8);
    fill(st.activity, feed.length ? feed.map((i) => h("div", { class: "feed-row" }, h("span", { class: "feed-ic" }, icon(i.ic, 16)),
      h("div", null, h("div", null, i.text), h("small", { class: "muted" }, `${timeAgo(i.time)} · block #${i.block}`))))
      : emptyState({ ic: "activity", title: "No activity yet", text: m.role === "student" ? "Claim the faucet to get your first PTC." : "Actions you take will appear here." }));

    // Badges
    fill(st.badges, mine.length ? mine.map((t) => badgeCard({ id: t.id, metadata: t.metadata, onClick: () => openBadge(ctx, t) }))
      : emptyState({ ic: "hexagon", title: "No badge yet", text: "Mint an AI-generated SentientNodes badge with 50 PTC.", action: h("a", { class: "btn primary", href: "#/mint" }, "Mint a badge") }));
  },
};

function updateCountdown(ctx) {
  if (!st?.countdown || !ctx.store.snap) return;
  const left = (st.cooldownEnds || 0) - Date.now() / 1000;
  const reserveOk = ctx.store.snap.ptc.reserve >= ctx.store.snap.ptc.faucetAmount;
  if (left > 0) {
    fill(st.countdown, icon("clock", 16), h("span", null, "Next claim in "), h("b", null, duration(left)));
    st.claimBtn.disabled = true;
  } else {
    fill(st.countdown, icon("check", 16), h("span", null, reserveOk ? "Available now" : "Reserve empty"));
    st.claimBtn.disabled = !reserveOk;
  }
}
