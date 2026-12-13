// Explorer: the latest blocks and transactions of the Ganache chain, decoded with the contract ABIs.
import { h, icon, fill, statTile, timeAgo, short, modal, kv, copyBtn, fmtPTC, emptyState } from "../ui.js";

const { ethers } = window;
let st = null;

function fmtArg(v) {
  if (typeof v === "bigint") return v >= 10n ** 15n ? `${v} (${fmtPTC(v)} PTC)` : String(v);
  if (Array.isArray(v)) return `[${v.map(fmtArg).join(", ")}]`;
  return String(v);
}
function argList(fragment, args, ctx) {
  return fragment.inputs.map((p, i) => {
    const v = args[i];
    const shown = p.type === "address" ? `${ctx.nameOf(v)} (${short(v)})` : fmtArg(v);
    return [p.name || `arg${i}`, h("code", null, shown)];
  });
}

function openTx(ctx, row) {
  modal({
    title: `Transaction · block #${row.block}`,
    wide: true,
    body: h("div", null,
      kv([
        ["Hash", h("span", { class: "mono-wrap" }, h("code", null, row.hash), copyBtn(row.hash))],
        ["Status", row.status === 1 ? h("span", { class: "pill good" }, icon("check", 13), "success") : h("span", { class: "pill bad" }, icon("x", 13), "reverted")],
        ["From", `${ctx.nameOf(row.from)} (${row.from})`],
        ["To", row.to ? `${ctx.nameOf(row.to)} (${row.to})` : `contract creation → ${row.created}`],
        ["Function", row.call ? h("code", null, row.call.signature) : row.action],
        ["Gas used", Number(row.gasUsed).toLocaleString("en-US")],
        ["Time", new Date(row.time * 1000).toLocaleString()],
      ]),
      row.call ? [h("h4", null, "Decoded input"), kv(argList(row.call.fragment, row.call.args, ctx))] : null,
      h("h4", null, `Events (${row.logs.length})`),
      row.logs.length ? row.logs.map((l) => h("div", { class: "event" }, h("b", null, `${l.contract}.${l.name}`), kv(argList(l.fragment, l.args, ctx))))
        : h("p", { class: "muted" }, row.status === 1 ? "No decoded events." : "A reverted transaction emits no events and changes no state (only gas is spent).")),
  });
}

export default {
  id: "explorer",
  title: "Explorer",
  icon: "activity",
  render(root, ctx) {
    st = { loading: false };
    root.append(
      st.kpis = h("div", { class: "kpi-row" }),
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h3", null, icon("activity", 18), "Latest transactions"), h("span", { class: "muted small" }, "decoded with the PortunusCoin and SentientNodes ABIs · click a row for details")),
        st.table = h("div", { class: "table-wrap" }, h("p", { class: "muted" }, "Loading…"))));
  },
  async refresh(ctx) {
    if (!st || !ctx.store.snap || st.loading) return;
    st.loading = true;
    try {
      const snap = ctx.store.snap;
      const rows = await ctx.chain.recentTransactions(40);
      fill(st.kpis,
        statTile({ ic: "cube", label: "Latest block", value: `#${snap.block}`, sub: timeAgo(snap.time) }),
        statTile({ ic: "activity", label: "Transactions shown", value: String(rows.length), sub: "last 40 blocks" }),
        statTile({ ic: "check", label: "Successful", value: String(rows.filter((r) => r.status === 1).length), sub: `${rows.filter((r) => r.status !== 1).length} reverted` }),
        statTile({ ic: "cube", label: "Network", value: `chain ${ctx.store.config.chainId}`, sub: ctx.store.config.ganacheRpc }));
      fill(st.table, rows.length ? h("table", { class: "table clickable" },
        h("thead", null, h("tr", null, ["Block", "Age", "From", "To", "Action", "Gas used", "Status"].map((t, i) => h("th", { class: i === 5 ? "num" : "" }, t)))),
        h("tbody", null, rows.map((r) => h("tr", { tabindex: "0", onClick: () => openTx(ctx, r), onKeydown: (e) => { if (e.key === "Enter") openTx(ctx, r); } },
          h("td", null, `#${r.block}`), h("td", null, timeAgo(r.time)),
          h("td", null, ctx.nameOf(r.from)),
          h("td", null, r.to ? ctx.nameOf(r.to) : h("span", { class: "muted" }, `new: ${ctx.nameOf(r.created) || short(r.created)}`)),
          h("td", null, h("span", { class: "pill fn" }, r.action)),
          h("td", { class: "num" }, Number(r.gasUsed).toLocaleString("en-US")),
          h("td", null, r.status === 1 ? h("span", { class: "pill good" }, icon("check", 13), "success") : h("span", { class: "pill bad" }, icon("x", 13), "reverted"))))))
        : emptyState({ ic: "activity", title: "No transaction yet" }));
    } finally {
      st.loading = false;
    }
  },
};
