// AI Studio: drive ai-pipeline/generate_nft.py (Stable Diffusion Turbo) from the browser,
// then mint the result as a new badge or apply it to an existing badge with evolveNode().
import { h, icon, fill, callout, copyBtn, trait, badgeTitle, ipfsToUrl, duration, timeAgo, levelPill, modal, emptyState } from "../ui.js";

let st = null;
const COLORS = { "Neon Cyan": "#22d3ee", "Solar Gold": "#f5b041", "Emerald": "#10b981", "Crimson": "#dc2626", "Royal Violet": "#8b5cf6", "Ice Blue": "#93c5fd" };
const ACHIEVEMENTS = ["Blockchain Pioneer", "Top Grade - AI Midterm", "Best Group Project", "Hackathon Winner", "Perfect Attendance", "Research Paper Published"];
const EXPECTED_SECONDS = 85;
const randomSeed = () => Math.floor(Math.random() * 1_000_000);

function prompt(ai, cls, level, color) {
  if (!ai?.base_prompt) return "";
  return ai.base_prompt.replace("{motif}", ai.classes[cls] || "").replace("{evolution}", ai.evolution[String(level)] || "").replace("{color}", (color || "").toLowerCase());
}

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || r.statusText);
  return json;
}

export default {
  id: "studio",
  title: "AI Studio",
  icon: "sparkles",
  render(root, ctx, params) {
    const ai = ctx.store.config.ai;
    st = {
      mode: params.get("mode") === "evolve" ? "evolve" : "new",
      form: { name: "", nameEdited: false, nodeClass: "Oracle", coreColor: "Neon Cyan", achievement: ACHIEVEMENTS[0], seed: randomSeed() },
      evolveToken: params.get("token") ? Number(params.get("token")) : null,
      evolveAchievement: "",
      jobs: [], activeJob: null,
    };
    if (!ai?.available) {
      root.append(callout("bad", "AI pipeline not available", "The server could not find ai-pipeline/.venv. Create it with: cd ai-pipeline && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt"));
      return;
    }
    root.append(
      st.tabs = h("div", { class: "tabs" }),
      h("div", { class: "studio-layout" },
        st.formCard = h("section", { class: "card" }),
        h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("cpu", 18), "Generation")), st.output = h("div"))),
      h("section", { class: "card" }, h("div", { class: "card-head" }, h("h3", null, icon("layers", 18), "Recent generations"), h("span", { class: "muted small" }, `${ai.model} · runs on this computer`)),
        st.jobsList = h("div", { class: "jobs" })));
    this.renderForm(ctx);
    const poll = async () => {
      try {
        const jobs = await api("/api/ai/jobs");
        const finished = jobs.some((j) => j.status === "done" && !st.jobs.find((o) => o.id === j.id && o.status === "done"));
        st.jobs = jobs;
        if (!st.activeJob) st.activeJob = jobs.find((j) => j.status === "running" || j.status === "queued")?.id || null;
        if (finished) await ctx.loadArtworks();
        this.renderOutput(ctx);
        this.renderJobs(ctx);
      } catch {}
    };
    poll();
    const timer = setInterval(poll, 1500);
    return () => clearInterval(timer);
  },

  refresh(ctx) {
    if (!st?.formCard) return;
    if (st.mode === "evolve") this.renderForm(ctx);
    this.renderJobs(ctx);
  },

  renderForm(ctx) {
    const ai = ctx.store.config.ai;
    const snap = ctx.store.snap;
    const role = ctx.me().role;
    const canEvolve = role === "admin" || role === "oracle";
    fill(st.tabs,
      h("button", { class: `tab${st.mode === "new" ? " on" : ""}`, onClick: () => { st.mode = "new"; this.renderForm(ctx); } }, icon("sparkles", 16), "New badge artwork"),
      h("button", { class: `tab${st.mode === "evolve" ? " on" : ""}`, onClick: () => { st.mode = "evolve"; this.renderForm(ctx); } }, icon("layers", 16), "Evolve a badge"));

    if (st.mode === "new") {
      const f = st.form;
      const nextId = snap ? snap.sn.minted + 1 : 1;
      if (!f.nameEdited) f.name = `The ${f.coreColor} ${f.nodeClass}`;
      const preview = h("pre", { class: "prompt-box" }, prompt(ai, f.nodeClass, 1, f.coreColor));
      const update = () => { if (!f.nameEdited) nameInput.value = f.name = `The ${f.coreColor} ${f.nodeClass}`; preview.textContent = prompt(ai, f.nodeClass, 1, f.coreColor); };
      const nameInput = h("input", { class: "input", value: f.name, maxlength: "60", onInput: (e) => { f.name = e.target.value; f.nameEdited = true; } });
      const seedInput = h("input", { class: "input", type: "number", min: "0", max: "2147483647", value: String(f.seed), onInput: (e) => { f.seed = Number(e.target.value); } });
      const achInput = h("input", { class: "input", value: f.achievement, maxlength: "80", onInput: (e) => { f.achievement = e.target.value; } });
      fill(st.formCard,
        h("div", { class: "card-head" }, h("h3", null, icon("sparkles", 18), `Artwork for badge #${nextId}`)),
        h("label", { class: "field" }, h("span", null, "Node class"),
          h("div", { class: "class-grid" }, Object.entries(ai.classes).map(([cls, motif]) => h("button", {
            class: `class-card${f.nodeClass === cls ? " on" : ""}`, type: "button",
            onClick: () => { f.nodeClass = cls; this.renderForm(ctx); } }, h("b", null, cls), h("small", null, motif))))),
        h("label", { class: "field" }, h("span", null, "Core colour"),
          h("div", { class: "swatches" }, Object.entries(COLORS).map(([name, hex]) => h("button", {
            class: `swatch${f.coreColor === name ? " on" : ""}`, type: "button", title: name,
            onClick: () => { f.coreColor = name; this.renderForm(ctx); } }, h("span", { class: "swatch-dot", style: { background: hex } }), name)))),
        h("div", { class: "grid-2 tight" },
          h("label", { class: "field" }, h("span", null, "Badge name"), nameInput),
          h("label", { class: "field" }, h("span", null, "Seed"), h("div", { class: "input-row" }, seedInput,
            h("button", { class: "icon-btn big", type: "button", title: "Random seed", onClick: () => { f.seed = randomSeed(); seedInput.value = String(f.seed); } }, icon("dice", 18))))),
        h("label", { class: "field" }, h("span", null, "Achievement"), achInput,
          h("div", { class: "chips" }, ACHIEVEMENTS.map((a) => h("button", { class: "chip", type: "button", onClick: () => { f.achievement = a; achInput.value = a; } }, a)))),
        h("label", { class: "field" }, h("span", null, "Prompt sent to Stable Diffusion (built from the traits)"), preview),
        h("button", { class: "btn primary wide", onClick: () => this.generate(ctx, {
          student: ctx.store.account, name: f.name, nodeClass: f.nodeClass, coreColor: f.coreColor, level: 1, achievement: f.achievement, seed: f.seed, purpose: "mint" }) },
          icon("sparkles", 16), "Generate with SD-Turbo"));
      update();
      return;
    }

    // Evolve mode
    const tokens = (snap?.tokens || []).filter((t) => Number(trait(t.metadata, "Evolution Level") || 1) < 3);
    if (!canEvolve) {
      fill(st.formCard, h("div", { class: "card-head" }, h("h3", null, icon("layers", 18), "Evolve a badge")),
        callout("info", "AI oracle or University Admin only", "Evolving a badge changes its on-chain metadata, so only the AI Oracle (or the admin) can do it. Switch account in the top-right menu to try it."));
      return;
    }
    if (!tokens.length) {
      fill(st.formCard, h("div", { class: "card-head" }, h("h3", null, icon("layers", 18), "Evolve a badge")),
        emptyState({ ic: "layers", title: "No badge to evolve", text: "All badges are at the maximum level (3) or none has been minted." }));
      return;
    }
    if (!tokens.find((t) => t.id === st.evolveToken)) st.evolveToken = tokens[0].id;
    const token = tokens.find((t) => t.id === st.evolveToken);
    const meta = token.metadata || {};
    const level = Number(trait(meta, "Evolution Level") || 1) + 1;
    const params = {
      tokenId: token.id, name: badgeTitle(meta), nodeClass: trait(meta, "Node Class"), coreColor: trait(meta, "Core Color"),
      level, seed: Number(meta.ai_provenance?.seed ?? randomSeed()), purpose: "evolve",
    };
    const achInput = h("input", { class: "input", value: st.evolveAchievement, maxlength: "80", placeholder: "e.g. Top Grade - Blockchain Final", onInput: (e) => { st.evolveAchievement = e.target.value; } });
    fill(st.formCard,
      h("div", { class: "card-head" }, h("h3", null, icon("layers", 18), "Evolve a badge")),
      h("label", { class: "field" }, h("span", null, "Badge"),
        h("select", { class: "input", onChange: (e) => { st.evolveToken = Number(e.target.value); this.renderForm(ctx); } },
          tokens.map((t) => h("option", { value: String(t.id), selected: t.id === token.id }, `#${t.id} ${badgeTitle(t.metadata)} — ${ctx.nameOf(t.owner)} (level ${trait(t.metadata, "Evolution Level") || 1})`)))),
      h("div", { class: "evolve-row" },
        h("img", { src: ipfsToUrl(meta.image), alt: "" }), icon("arrowRight", 22),
        h("div", null, levelPill(level), h("p", { class: "muted small" }, `Same class (${params.nodeClass}), colour (${params.coreColor}) and seed (${params.seed}); the prompt switches to “${ctx.store.config.ai.evolution[String(level)]}”.`))),
      h("label", { class: "field" }, h("span", null, "New achievement that triggers the evolution"), achInput),
      h("label", { class: "field" }, h("span", null, "Prompt"), h("pre", { class: "prompt-box" }, prompt(ctx.store.config.ai, params.nodeClass, level, params.coreColor))),
      h("button", { class: "btn primary wide", onClick: () => {
        if (!st.evolveAchievement.trim()) { ctx.ui.toast({ kind: "error", title: "Achievement required", body: "Describe the new achievement first." }); return; }
        this.generate(ctx, { ...params, achievement: st.evolveAchievement.trim() });
      } }, icon("sparkles", 16), `Generate level ${level} artwork`));
  },

  async generate(ctx, body) {
    try {
      const job = await api("/api/ai/generate", body);
      st.activeJob = job.id;
      st.jobs = [job, ...st.jobs.filter((j) => j.id !== job.id)];
      this.renderOutput(ctx);
      ctx.ui.toast({ kind: "info", title: "Generation started", body: `Stable Diffusion Turbo is drawing “${body.name}” (about 1–1.5 min on CPU).` });
    } catch (e) {
      ctx.ui.toast({ kind: "error", title: "Could not start the generation", body: e.message });
    }
  },

  renderOutput(ctx) {
    if (!st?.output) return;
    const job = st.jobs.find((j) => j.id === st.activeJob) || st.jobs.find((j) => j.status === "running") || st.jobs[0];
    if (!job) {
      fill(st.output, emptyState({ ic: "sparkles", title: "Nothing generated yet", text: "Choose the traits and click Generate. The image, its IPFS CID and the ERC-721 metadata appear here." }));
      return;
    }
    fill(st.output, this.jobView(ctx, job, true));
  },

  jobView(ctx, job, large) {
    const p = job.params;
    const head = h("div", { class: "job-head" }, h("b", null, `${p.purpose === "evolve" ? `Evolution · #${p.tokenId}` : "New artwork"} · ${p.name}`),
      h("span", { class: `pill status-${job.status}` }, job.status));
    if (job.status === "queued") return h("div", { class: "job" }, head, h("p", { class: "muted" }, `Waiting in the queue (position ${job.position || 1}).`));
    if (job.status === "running") {
      const el = (Date.now() - job.startedAt) / 1000;
      return h("div", { class: "job" }, head,
        h("div", { class: "gen-progress" }, h("div", { class: "gen-bar", style: { width: `${Math.min(95, (el / EXPECTED_SECONDS) * 100)}%` } })),
        h("p", { class: "muted small" }, h("span", { class: "spinner inline" }), ` Generating… ${duration(el)} elapsed (usually ~${EXPECTED_SECONDS} s on CPU)`),
        h("pre", { class: "log" }, (job.log || []).slice(-4).join("\n") || "Loading Stable Diffusion Turbo…"));
    }
    if (job.status === "error") return h("div", { class: "job" }, head, callout("bad", "Generation failed", job.error), h("pre", { class: "log" }, (job.log || []).slice(-8).join("\n")));
    const r = job.result;
    const role = ctx.me().role;
    const used = ctx.store.snap?.usedUris?.has(r.tokenUri);
    const review = p.purpose === "mint" ? (job.review || { status: "pending", reason: "" }) : null;
    const actions = p.purpose === "evolve"
      ? h("button", { class: "btn primary", disabled: used || !(role === "admin" || role === "oracle"),
        title: role === "student" ? "Only the AI Oracle or the admin can evolve a badge" : "",
        onClick: () => ctx.tx(`Evolve badge #${p.tokenId} to level ${p.level}`, "SentientNodes", "evolveNode", [p.tokenId, r.tokenUri]) },
        icon("layers", 16), used ? "Applied on-chain" : `Evolve badge #${p.tokenId} (evolveNode)`)
      : review.status === "approved"
        ? h("a", { class: `btn primary${used ? " disabled" : ""}`, href: used ? null : `#/mint?art=${encodeURIComponent(r.id)}` }, icon("hexagon", 16), used ? "Already minted" : "Mint this badge")
        : h("span", { class: `pill ${review.status === "rejected" ? "bad" : ""}` }, review.status === "rejected" ? "Request rejected" : "Awaiting university approval");
    return h("div", { class: `job done${large ? " large" : ""}` }, head,
      h("div", { class: "job-result" },
        h("img", { src: r.imageUrl, alt: r.metadata?.name || "" }),
        h("div", null,
          levelPill(p.level),
          h("dl", { class: "kv tight" },
            h("dt", null, "Seed"), h("dd", null, String(p.seed)),
            h("dt", null, "Time"), h("dd", null, `${Math.round((job.finishedAt - job.startedAt) / 1000)} s`),
            h("dt", null, "Image CID"), h("dd", { class: "mono-wrap" }, h("code", null, r.imageCid), copyBtn(r.imageCid)),
            h("dt", null, "tokenURI"), h("dd", { class: "mono-wrap" }, h("code", null, r.tokenUri), copyBtn(r.tokenUri))),
          review ? review.status === "rejected"
            ? callout("bad", "Artwork request rejected", review.reason || "Ask the university administrator for details, then submit a new request.")
            : review.status === "pending"
              ? callout("info", "Awaiting approval", "The university administrator must approve this artwork for your wallet before it can be minted.")
              : callout("good", "Artwork approved", "You can now mint this badge from the Mint page.")
            : null,
          h("div", { class: "row-actions" }, actions,
            h("button", { class: "btn", onClick: () => modal({ title: r.metadata?.name || "Metadata", body: h("pre", { class: "json" }, JSON.stringify(r.metadata, null, 2)) }) }, "Metadata JSON")))));
  },

  renderJobs(ctx) {
    if (!st?.jobsList) return;
    const jobs = st.jobs.slice(0, 12);
    fill(st.jobsList, jobs.length ? jobs.map((j) => h("button", { class: `job-row${j.id === st.activeJob ? " on" : ""}`, onClick: () => { st.activeJob = j.id; this.renderOutput(ctx); this.renderJobs(ctx); } },
      j.result ? h("img", { src: j.result.imageUrl, alt: "" }) : h("span", { class: "job-thumb" }, j.status === "running" ? h("span", { class: "spinner" }) : icon(j.status === "error" ? "alert" : "clock", 18)),
      h("span", { class: "job-row-text" }, h("b", null, `${j.params.purpose === "evolve" ? `#${j.params.tokenId} ` : ""}${j.params.name}`), h("small", null, `${j.params.purpose === "evolve" ? `evolve → level ${j.params.level}` : "new badge"} · ${timeAgo(j.createdAt / 1000)}`)),
      h("span", { class: `pill status-${j.status}` }, j.status)))
      : h("p", { class: "muted" }, "Your generations will be listed here."));
  },
};
