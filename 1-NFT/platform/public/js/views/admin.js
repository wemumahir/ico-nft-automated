// Admin console (contract owner): reward students, manage the directory and the contract settings.
import { h, icon, fill, fmtPTC, statTile, meter, callout, short, copyBtn, rolePill, avatar } from "../ui.js";

const { ethers } = window;
let st = null;
const lower = (a) => (a || "").toLowerCase();
const REASONS = ["Top grade - Blockchain final", "Best AI project", "Hackathon winner", "Perfect attendance", "Helped classmates", "Research paper published"];
const INITIAL_RESERVE = 500_000;

function parsePTC(v) {
  const n = String(v ?? "").trim();
  if (!/^\d+(\.\d{1,18})?$/.test(n)) throw new Error("Enter a positive number of PTC");
  return ethers.parseUnits(n, 18);
}

export default {
  id: "admin",
  title: "Admin",
  icon: "shield",
  render(root, ctx) {
    st = { reward: { to: "", amount: "25", reason: REASONS[0] } };
    root.append(
      st.notice = h("div"),
      st.kpis = h("div", { class: "kpi-row five" }),
      h("div", { class: "grid-2" },
        st.rewardCard = h("section", { class: "card" }),
        st.settings = h("section", { class: "card" })),
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("users", 18), "Student directory"),
        h("span", { class: "muted small" }, "names are kept by the platform (off-chain); balances and badges are read from the chain")),
        st.people = h("div", { class: "table-wrap" }), st.register = h("div")),
      st.requests = h("section", { class: "card" }),
      st.contracts = h("section", { class: "card" }));
  },
  refresh(ctx) {
    if (!st || !ctx.store.snap) return;
    const snap = ctx.store.snap;
    const isAdmin = ctx.me().role === "admin";
    const adminName = ctx.nameOf(snap.ptc.owner);
    fill(st.notice, isAdmin ? null : callout("info", "Read-only view", `Only the contract owner (${adminName}) can change anything here. Switch account in the top-right menu to manage the platform.`));

    const reserve = Number(ethers.formatUnits(snap.ptc.reserve, 18));
    fill(st.kpis,
      statTile({ ic: "coins", label: "Total supply", value: `${fmtPTC(snap.ptc.totalSupply, 0)} PTC`, sub: "fixed — no mint function" }),
      h("div", { class: "stat" }, h("div", { class: "stat-label" }, icon("droplet", 15), "Reward reserve"), h("div", { class: "stat-value" }, `${fmtPTC(snap.ptc.reserve, 0)} PTC`),
        meter({ value: reserve, max: INITIAL_RESERVE, label: "Reserve remaining", note: `${((reserve / INITIAL_RESERVE) * 100).toFixed(2)}% of the initial 500,000` })),
      statTile({ ic: "wallet", label: "Treasury", value: `${fmtPTC(snap.balances.get(lower(snap.sn.treasury)) ?? 0n, 0)} PTC`, sub: ctx.nameOf(snap.sn.treasury) }),
      h("div", { class: "stat" }, h("div", { class: "stat-label" }, icon("hexagon", 15), "Badges minted"), h("div", { class: "stat-value" }, `${snap.sn.minted} / ${snap.sn.maxSupply.toLocaleString("en-US")}`),
        meter({ value: snap.sn.minted, max: snap.sn.maxSupply, label: "Badges minted", note: "scarcity cap enforced by the contract" })),
      statTile({ ic: "sliders", label: "Mint price", value: `${fmtPTC(snap.sn.mintPrice)} PTC`, sub: `faucet ${fmtPTC(snap.ptc.faucetAmount)} PTC / ${Math.round(snap.ptc.faucetCooldown / 3600)} h` }));

    // Reward form
    const students = ctx.students();
    if (!st.reward.to || !students.find((p) => lower(p.address) === lower(st.reward.to))) st.reward.to = students[0]?.address || "";
    const r = st.reward;
    const amountInput = h("input", { class: "input", inputmode: "decimal", value: r.amount, onInput: (e) => { r.amount = e.target.value; } });
    const reasonInput = h("input", { class: "input", value: r.reason, maxlength: "120", onInput: (e) => { r.reason = e.target.value; } });
    fill(st.rewardCard,
      h("div", { class: "card-head" }, h("h3", null, icon("gift", 18), "Reward a student")),
      h("p", { class: "muted" }, "rewardStudent() transfers PTC from the reserve and stores the reason in the StudentRewarded event: a permanent, public record."),
      h("label", { class: "field" }, h("span", null, "Student"),
        h("select", { class: "input", disabled: !isAdmin, onChange: (e) => { r.to = e.target.value; } },
          students.map((p) => h("option", { value: p.address, selected: lower(p.address) === lower(r.to) }, `${p.name} — ${short(p.address)} (${fmtPTC(snap.balances.get(lower(p.address)) ?? 0n)} PTC)`)))),
      h("label", { class: "field" }, h("span", null, "Amount (PTC)"), amountInput),
      h("label", { class: "field" }, h("span", null, "Reason (stored on-chain)"), reasonInput,
        h("div", { class: "chips" }, REASONS.map((x) => h("button", { class: "chip", type: "button", onClick: () => { r.reason = x; reasonInput.value = x; } }, x)))),
      h("button", { class: "btn primary wide", disabled: !isAdmin, onClick: () => {
        let amount;
        try { amount = parsePTC(r.amount); } catch (e) { ctx.ui.toast({ kind: "error", title: "Invalid amount", body: e.message }); return; }
        if (!r.reason.trim()) { ctx.ui.toast({ kind: "error", title: "Reason required", body: "Every reward carries a reason." }); return; }
        ctx.tx(`Reward ${ctx.nameOf(r.to)} +${r.amount} PTC`, "PortunusCoin", "rewardStudent", [r.to, amount, r.reason.trim()]);
      } }, icon("gift", 16), "Send reward"));

    // Settings
    const priceInput = h("input", { class: "input", inputmode: "decimal", value: ethers.formatUnits(snap.sn.mintPrice, 18).replace(/\.0$/, "") });
    const faucetInput = h("input", { class: "input", inputmode: "decimal", value: ethers.formatUnits(snap.ptc.faucetAmount, 18).replace(/\.0$/, "") });
    const cooldownInput = h("input", { class: "input", type: "number", min: "0", value: String(snap.ptc.faucetCooldown / 3600) });
    const oracleSelect = h("select", { class: "input", disabled: !isAdmin }, ctx.store.people.map((p) => h("option", { value: p.address, selected: lower(p.address) === lower(snap.sn.oracle) }, `${p.name} — ${short(p.address)}`)));
    const treasurySelect = h("select", { class: "input", disabled: !isAdmin },
      h("option", { value: snap.ptc.owner, selected: lower(snap.sn.treasury) === lower(snap.ptc.owner) }, `${adminName} (university account)`));
    const row = (label, current, input, onSave) => h("div", { class: "setting" },
      h("div", null, h("b", null, label), h("small", { class: "muted" }, "current: ", current)),
      h("div", { class: "input-row" }, input, h("button", { class: "btn", disabled: !isAdmin, onClick: onSave }, "Save")));
    const guard = (fn) => () => { try { fn(); } catch (e) { ctx.ui.toast({ kind: "error", title: "Invalid value", body: e.message }); } };
    fill(st.settings,
      h("div", { class: "card-head" }, h("h3", null, icon("sliders", 18), "Contract settings")),
      row("Mint price (PTC)", `${fmtPTC(snap.sn.mintPrice)} PTC`, priceInput, guard(() => ctx.tx("Set mint price", "SentientNodes", "setMintPrice", [parsePTC(priceInput.value)]))),
      row("Faucet amount (PTC) / cooldown (hours)", `${fmtPTC(snap.ptc.faucetAmount)} PTC / ${snap.ptc.faucetCooldown / 3600} h`,
        h("div", { class: "input-row" }, faucetInput, cooldownInput),
        guard(() => {
          const hours = Number(cooldownInput.value);
          if (!Number.isFinite(hours) || hours < 0) throw new Error("Cooldown must be a positive number of hours");
          ctx.tx("Update faucet settings", "PortunusCoin", "setFaucetSettings", [parsePTC(faucetInput.value), BigInt(Math.round(hours * 3600))]);
        })),
      row("AI oracle", ctx.nameOf(snap.sn.oracle), oracleSelect, guard(() => ctx.tx("Set AI oracle", "SentientNodes", "setAIOracle", [oracleSelect.value]))),
      row("Treasury (receives mint payments)", ctx.nameOf(snap.sn.treasury), treasurySelect, guard(() => ctx.tx("Set treasury", "SentientNodes", "setTreasury", [treasurySelect.value]))));

    // Directory
    fill(st.people, h("table", { class: "table" },
      h("thead", null, h("tr", null, h("th", null, "Name"), h("th", null, "Role"), h("th", null, "Address"), h("th", null, "Eligibility"), h("th", { class: "num" }, "PTC"), h("th", { class: "num" }, "Badges"))),
      h("tbody", null, ctx.store.people.map((p) => {
        const role = ctx.roleOf(p.address);
        const eligible = snap.verified.get(lower(p.address));
        return h("tr", null, h("td", null, h("span", { class: "name-cell" }, avatar(p.name, role, 26), h("b", null, p.name))), h("td", null, rolePill(role)),
          h("td", null, h("code", null, short(p.address, 6)), copyBtn(p.address)),
          h("td", null, role === "student" ? h("button", { class: `btn small${eligible ? " good" : ""}`, disabled: !isAdmin, onClick: () => ctx.tx(`${eligible ? "Revoke" : "Verify"} ${p.name}`, "PortunusCoin", "setStudentVerification", [p.address, !eligible]) }, eligible ? "Verified" : "Verify") : h("span", { class: "muted small" }, "N/A")),
          h("td", { class: "num" }, fmtPTC(snap.balances.get(lower(p.address)) ?? 0n)),
          h("td", { class: "num" }, String(snap.tokens.filter((t) => lower(t.owner) === lower(p.address)).length)));
      }))));
    if (!st.registerBuilt) {
      st.registerBuilt = true;
      const addrIn = h("input", { class: "input", placeholder: "0x… address", maxlength: "42" });
      const nameIn = h("input", { class: "input", placeholder: "Display name", maxlength: "40" });
      fill(st.register, h("div", { class: "register" }, h("b", null, "Register or rename"), addrIn, nameIn,
        h("button", { class: "btn", onClick: async () => {
          let res;
          try { res = await ctx.adminFetch("/api/people", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: addrIn.value.trim(), name: nameIn.value.trim() }) }); }
          catch (e) { ctx.ui.toast({ kind: "error", title: "Directory", body: e.message }); return; }
          const json = await res.json();
          if (!res.ok) { ctx.ui.toast({ kind: "error", title: "Directory", body: json.error }); return; }
          ctx.store.people = json;
          ctx.ui.toast({ kind: "success", title: "Directory updated", body: `${nameIn.value.trim()} saved.` });
          addrIn.value = ""; nameIn.value = "";
          ctx.refresh();
        } }, icon("users", 16), "Save")));
    }

    fill(st.requests,
      h("div", { class: "card-head" }, h("h3", null, icon("check", 18), "Badge approval requests")),
      h("p", { class: "muted" }, "A generated artwork can receive an oracle signature only after the university approves it for its requested student wallet."),
      h("div", { class: "muted" }, isAdmin ? "Loading requests…" : "Only the university admin can review requests."));
    if (isAdmin) this.loadRequests(ctx);

    // Contracts
    const c = ctx.store.config;
    fill(st.contracts,
      h("div", { class: "card-head" }, h("h3", null, icon("cube", 18), "Deployment")),
      h("div", { class: "deploy-grid" },
        [["PortunusCoin (ERC-20)", c.contracts.PortunusCoin], ["SentientNodes (ERC-721)", c.contracts.SentientNodes]].map(([n, a]) =>
          h("div", { class: "deploy" }, h("small", { class: "muted" }, n), h("div", null, h("code", null, a), copyBtn(a)))),
        h("div", { class: "deploy" }, h("small", { class: "muted" }, "Network"), h("div", null, h("code", null, `${c.ganacheRpc} · chain ${c.chainId}`))),
        h("div", { class: "deploy" }, h("small", { class: "muted" }, "Owner"), h("div", null, h("b", null, adminName), " ", h("code", null, short(snap.ptc.owner))))));
  },
  async loadRequests(ctx) {
    try {
      const response = await ctx.adminFetch("/api/admin/artwork-requests");
      const requests = await response.json();
      if (!response.ok) throw new Error(requests.error || "Could not load requests");
      fill(st.requests,
        h("div", { class: "card-head" }, h("h3", null, icon("check", 18), "Badge approval requests")),
        requests.length ? h("div", { class: "table-wrap" }, h("table", { class: "table" },
          h("thead", null, h("tr", null, h("th", null, "Artwork"), h("th", null, "Student"), h("th", null, "Status"), h("th", null, "Action"))),
          h("tbody", null, requests.map((r) => h("tr", null,
            h("td", null, r.name), h("td", null, ctx.nameOf(r.student)),
            h("td", null, r.status === "approved" ? "Approved" : r.status === "rejected" ? `Rejected: ${r.reason}` : "Pending"),
            h("td", null, h("div", { class: "row-actions" },
              r.status !== "approved" ? h("button", { class: "btn small primary", onClick: async () => {
                try {
                  const approve = await ctx.adminFetch("/api/admin/artwork-approvals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ artworkId: r.artworkId, student: r.student }) });
                  const result = await approve.json(); if (!approve.ok) throw new Error(result.error || "Approval failed");
                  ctx.ui.toast({ kind: "success", title: "Artwork approved", body: "The student can now request a signed mint authorization." });
                  this.loadRequests(ctx);
                } catch (e) { ctx.ui.toast({ kind: "error", title: "Approval", body: e.message }); }
              } }, r.status === "rejected" ? "Approve instead" : "Approve") : null,
              r.status === "pending" ? h("button", { class: "btn small", onClick: async () => {
                const reason = window.prompt("Why is this artwork request rejected?", "");
                if (reason === null) return;
                try {
                  const reject = await ctx.adminFetch("/api/admin/artwork-rejections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ artworkId: r.artworkId, student: r.student, reason }) });
                  const result = await reject.json(); if (!reject.ok) throw new Error(result.error || "Rejection failed");
                  ctx.ui.toast({ kind: "info", title: "Artwork rejected", body: "The student can see the reason and create another request." });
                  this.loadRequests(ctx);
                } catch (e) { ctx.ui.toast({ kind: "error", title: "Rejection", body: e.message }); }
              } }, "Reject") : null))))))) : h("p", { class: "muted" }, "No artwork requests yet."));
    } catch (e) {
      fill(st.requests, h("div", { class: "card-head" }, h("h3", null, icon("check", 18), "Badge approval requests")), callout("bad", "Could not load requests", e.message));
    }
  },
};
