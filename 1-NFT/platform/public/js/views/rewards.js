// Rewards: who earned what. Faucet claims vs merit rewards (rewardStudent, with on-chain reasons).
import { h, s, icon, fill, fmtPTC, statTile, timeAgo, short, emptyState } from "../ui.js";

const { ethers } = window;
let st = null;
const lower = (a) => (a || "").toLowerCase();
const toNum = (wei) => Number(ethers.formatUnits(wei, 18));

function standings(ctx) {
  const snap = ctx.store.snap;
  return ctx.students().map((p) => {
    const a = lower(p.address);
    const claims = snap.events.claims.filter((e) => lower(e.address) === a);
    const merits = snap.events.rewards.filter((e) => lower(e.address) === a);
    const faucet = claims.reduce((t, e) => t + e.amount, 0n);
    const merit = merits.reduce((t, e) => t + e.amount, 0n);
    return { person: p, faucet, merit, total: faucet + merit, claims: claims.length, merits: merits.length,
      badges: snap.tokens.filter((t) => lower(t.owner) === a).length, balance: snap.balances.get(a) ?? 0n };
  }).sort((x, y) => (y.total > x.total ? 1 : y.total < x.total ? -1 : y.badges - x.badges));
}

function niceMax(v) {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((c) => c >= v);
}

// Horizontal stacked bar (part-to-whole per student): series 1 = faucet, series 2 = merit.
// Thin bars (18px), 2px surface gap between segments, 4px rounded data-end, square baseline,
// hairline grid, totals at the bar tip in text ink, per-segment hover tooltip.
function chart(rows, width) {
  const nameW = 128, tipW = 82, rowH = 34, bar = 18, top = 8, axisH = 26;
  const plotW = Math.max(120, width - nameW - tipW);
  const max = niceMax(Math.max(...rows.map((r) => toNum(r.total)), 1));
  const x = (v) => nameW + (v / max) * plotW;
  const height = top + rows.length * rowH + axisH;
  const svg = s("svg", { width: String(width), height: String(height), viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "PTC earned per student, faucet and merit rewards" });
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  for (const t of ticks) {
    svg.append(s("line", { x1: x(t), x2: x(t), y1: top - 4, y2: top + rows.length * rowH, class: "grid" }));
    svg.append(s("text", { x: x(t), y: top + rows.length * rowH + 17, class: "tick", "text-anchor": "middle" }, t >= 1000 ? `${t / 1000}K` : String(Math.round(t))));
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH + (rowH - bar) / 2;
    svg.append(s("text", { x: nameW - 12, y: y + bar / 2 + 4, class: "row-label", "text-anchor": "end" }, r.person.name));
    const segs = [{ key: "faucet", v: toNum(r.faucet), cls: "series-1", label: "Faucet claims", n: r.claims },
      { key: "merit", v: toNum(r.merit), cls: "series-2", label: "Merit rewards", n: r.merits }].filter((g) => g.v > 0);
    let cursor = 0;
    segs.forEach((g, j) => {
      const x0 = x(cursor) + (j > 0 ? 1 : 0);
      const x1 = x(cursor + g.v) - (j < segs.length - 1 ? 1 : 0);
      const w = Math.max(1, x1 - x0);
      const last = j === segs.length - 1;
      const rad = last ? Math.min(4, w) : 0;
      const d = `M${x0},${y} H${x0 + w - rad} Q${x0 + w},${y} ${x0 + w},${y + rad} V${y + bar - rad} Q${x0 + w},${y + bar} ${x0 + w - rad},${y + bar} H${x0} Z`;
      const seg = s("path", { d, class: `seg ${g.cls}`, tabindex: "0", "aria-label": `${r.person.name}: ${g.label} ${g.v} PTC` });
      const tip = `${r.person.name} · ${g.label}: ${g.v.toLocaleString("en-US")} PTC (${g.n} ${g.key === "faucet" ? "claim" : "reward"}${g.n === 1 ? "" : "s"})`;
      seg.addEventListener("mouseenter", (e) => showTip(e, tip));
      seg.addEventListener("mousemove", (e) => showTip(e, tip));
      seg.addEventListener("mouseleave", hideTip);
      seg.addEventListener("focus", (e) => showTip(e, tip));
      seg.addEventListener("blur", hideTip);
      svg.append(seg);
      cursor += g.v;
    });
    svg.append(s("text", { x: x(cursor) + 8, y: y + bar / 2 + 4, class: "tip-label" }, `${toNum(r.total).toLocaleString("en-US")} PTC`));
  });
  return svg;
}
function showTip(e, text) {
  const tip = st?.tooltip;
  if (!tip) return;
  tip.textContent = text;
  tip.hidden = false;
  const box = st.chartBox.getBoundingClientRect();
  const px = (e.clientX ?? box.left + 20) - box.left, py = (e.clientY ?? box.top + 20) - box.top;
  tip.style.left = `${Math.min(px + 14, box.width - 260)}px`;
  tip.style.top = `${py + 14}px`;
}
function hideTip() { if (st?.tooltip) st.tooltip.hidden = true; }

export default {
  id: "rewards",
  title: "Rewards",
  icon: "trophy",
  render(root, ctx) {
    st = {};
    root.append(
      st.kpis = h("div", { class: "kpi-row" }),
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h3", null, icon("trophy", 18), "PTC earned per student"), st.adminLink = h("span")),
        h("div", { class: "legend" },
          h("span", null, h("i", { class: "key series-1" }), "Faucet claims (claimFaucet)"),
          h("span", null, h("i", { class: "key series-2" }), "Merit rewards (rewardStudent)")),
        st.chartBox = h("div", { class: "chart-box" }, st.chart = h("div"), st.tooltip = h("div", { class: "chart-tip", hidden: true }))),
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("users", 18), "Leaderboard")), st.table = h("div", { class: "table-wrap" })),
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("gift", 18), "Merit rewards history"), h("span", { class: "muted small" }, "each reason is stored on-chain in the StudentRewarded event")),
        st.history = h("div", { class: "table-wrap" })));
    const ro = new ResizeObserver(() => this.drawChart(ctx));
    ro.observe(st.chartBox);
    return () => ro.disconnect();
  },
  drawChart(ctx) {
    if (!st?.chartBox || !ctx.store.snap) return;
    const rows = standings(ctx).filter((r) => r.total > 0n);
    const width = Math.floor(st.chartBox.clientWidth);
    fill(st.chart, rows.length && width > 0 ? chart(rows, width) : emptyState({ ic: "trophy", title: "No PTC earned yet", text: "Students earn PTC from the faucet and from merit rewards." }));
  },
  refresh(ctx) {
    if (!st || !ctx.store.snap) return;
    const snap = ctx.store.snap;
    const rows = standings(ctx);
    const faucetTotal = snap.events.claims.reduce((t, e) => t + e.amount, 0n);
    const meritTotal = snap.events.rewards.reduce((t, e) => t + e.amount, 0n);
    fill(st.kpis,
      statTile({ ic: "coins", label: "PTC distributed", value: `${fmtPTC(faucetTotal + meritTotal)} PTC`, sub: `${fmtPTC(faucetTotal)} faucet · ${fmtPTC(meritTotal)} merit` }),
      statTile({ ic: "gift", label: "Merit rewards", value: String(snap.events.rewards.length), sub: "granted by the University Admin" }),
      statTile({ ic: "users", label: "Students rewarded", value: String(rows.filter((r) => r.total > 0n).length), sub: `of ${rows.length} students` }),
      statTile({ ic: "droplet", label: "Reserve left", value: `${fmtPTC(snap.ptc.reserve, 0)} PTC`, sub: "fixed supply, no minting" }));
    fill(st.adminLink, ctx.me().role === "admin" ? h("a", { class: "btn small primary", href: "#/admin" }, icon("gift", 14), "Reward a student") : null);
    this.drawChart(ctx);
    fill(st.table, h("table", { class: "table" },
      h("thead", null, h("tr", null, ["Rank", "Student", "Faucet", "Merit", "Total earned", "Badges", "Balance"].map((t, i) => h("th", { class: i >= 2 ? "num" : "" }, t)))),
      h("tbody", null, rows.map((r, i) => h("tr", { class: lower(r.person.address) === lower(ctx.store.account) ? "me" : "" },
        h("td", null, r.total > 0n ? `#${i + 1}` : "—"),
        h("td", null, h("b", null, r.person.name), " ", h("code", { class: "muted" }, short(r.person.address))),
        h("td", { class: "num" }, fmtPTC(r.faucet)), h("td", { class: "num" }, fmtPTC(r.merit)),
        h("td", { class: "num" }, h("b", null, fmtPTC(r.total))), h("td", { class: "num" }, String(r.badges)), h("td", { class: "num" }, fmtPTC(r.balance)))))));
    const hist = [...snap.events.rewards].sort((a, b) => b.block - a.block);
    fill(st.history, hist.length ? h("table", { class: "table" },
      h("thead", null, h("tr", null, h("th", null, "When"), h("th", null, "Student"), h("th", { class: "num" }, "Amount"), h("th", null, "Reason"), h("th", null, "Block / tx"))),
      h("tbody", null, hist.map((e) => h("tr", null,
        h("td", null, timeAgo(e.time)), h("td", null, h("b", null, ctx.nameOf(e.address))), h("td", { class: "num" }, `+${fmtPTC(e.amount)} PTC`),
        h("td", null, `“${e.reason}”`), h("td", null, h("code", null, `#${e.block} · ${short(e.tx, 6)}`))))))
      : emptyState({ ic: "gift", title: "No merit reward yet", text: "The University Admin can reward a student from the Admin page." }));
  },
};
