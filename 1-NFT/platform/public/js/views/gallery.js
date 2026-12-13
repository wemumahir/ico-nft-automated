// Gallery: every minted SentientNodes badge, its AI provenance and on-chain history.
import { h, icon, fill, badgeCard, emptyState, modal, kv, copyBtn, trait, badgeTitle, ipfsToUrl, cidOf, levelPill, timeAgo, fmtPTC, short } from "../ui.js";

let st = null;
const lower = (a) => (a || "").toLowerCase();

export function availableArtworks(store) {
  const used = store.snap?.usedUris || new Set();
  return store.artworks.filter((a) => Number(trait(a.metadata, "Evolution Level") || 1) === 1 && !used.has(a.tokenUri));
}

export function openBadge(ctx, token) {
  const meta = token.metadata || {};
  const snap = ctx.store.snap;
  const prov = meta.ai_provenance || {};
  const history = [
    ...snap.events.mints.filter((e) => e.tokenId === token.id).map((e) => ({ ...e, text: `Minted by ${ctx.nameOf(e.address)} for ${fmtPTC(e.price)} PTC` })),
    ...snap.events.evolutions.filter((e) => e.tokenId === token.id).map((e) => ({ ...e, text: "Evolved by the AI oracle" })),
  ].sort((a, b) => a.block - b.block);
  modal({
    title: `SentientNode #${token.id} — ${badgeTitle(meta)}`,
    wide: true,
    body: h("div", { class: "badge-detail" },
      h("div", null, h("img", { class: "badge-detail-img", src: ipfsToUrl(meta.image), alt: meta.name || "" }),
        h("p", { class: "muted small" }, meta.description || "")),
      h("div", null,
        h("div", { class: "detail-pills" }, levelPill(Number(trait(meta, "Evolution Level") || 1)), h("span", { class: "pill" }, trait(meta, "Node Class")), h("span", { class: "pill" }, trait(meta, "Core Color"))),
        kv([
          ["Owner", h("span", null, ctx.nameOf(token.owner), " ", h("code", null, short(token.owner)))],
          ["Achievement", trait(meta, "Achievement")],
          ["Faculty", trait(meta, "Faculty")],
          ["tokenURI", h("span", { class: "mono-wrap" }, h("code", null, token.uri), copyBtn(token.uri))],
          ["Image CID", h("span", { class: "mono-wrap" }, h("code", null, cidOf(meta.image)), copyBtn(cidOf(meta.image)))],
        ]),
        h("h4", null, icon("cpu", 16), "AI provenance"),
        kv([["Model", prov.image_model], ["Seed", prov.seed], ["Steps · guidance", `${prov.steps} · ${prov.guidance_scale}`], ["Size", prov.size], ["Generated", prov.generated_at]]),
        h("details", { class: "prompt" }, h("summary", null, "Prompt"), h("p", null, prov.prompt || "")),
        h("h4", null, icon("activity", 16), "On-chain history"),
        h("div", { class: "feed" }, history.map((e) => h("div", { class: "feed-row" }, h("span", { class: "feed-ic" }, icon(e.text.startsWith("Minted") ? "hexagon" : "layers", 16)),
          h("div", null, h("div", null, e.text), h("small", { class: "muted" }, `block #${e.block} · ${timeAgo(e.time)} · tx ${short(e.tx, 6)}`))))),
        h("a", { class: "btn small", href: ipfsToUrl(token.uri), target: "_blank", rel: "noopener" }, icon("external", 14), "Open metadata JSON (IPFS)"))),
  });
}

export default {
  id: "gallery",
  title: "Gallery",
  icon: "image",
  render(root, ctx) {
    st = { filter: "all" };
    root.append(
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h3", null, icon("hexagon", 18), "Minted badges"), st.count = h("span", { class: "muted" })),
        st.chips = h("div", { class: "chips" }),
        st.grid = h("div", { class: "badge-grid" })),
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h3", null, icon("sparkles", 18), "AI artworks ready to mint"), h("a", { class: "link", href: "#/studio" }, "Create one in AI Studio ", icon("arrowRight", 14))),
        st.available = h("div", { class: "badge-grid small" })),
    );
    ctx.loadArtworks().then(() => this.refresh(ctx));
  },
  refresh(ctx) {
    if (!st || !ctx.store.snap) return;
    const snap = ctx.store.snap;
    const filters = [["all", "All"], ["mine", "Mine"], ["Oracle", "Oracle"], ["Sentinel", "Sentinel"], ["Scholar", "Scholar"], ["Architect", "Architect"]];
    fill(st.chips, filters.map(([k, label]) => h("button", { class: `chip${st.filter === k ? " on" : ""}`, onClick: () => { st.filter = k; this.refresh(ctx); } }, label)));
    const tokens = snap.tokens.filter((t) => st.filter === "all" || (st.filter === "mine" ? lower(t.owner) === lower(ctx.store.account) : trait(t.metadata, "Node Class") === st.filter));
    fill(st.count, `${tokens.length} of ${snap.sn.minted} · max ${snap.sn.maxSupply.toLocaleString("en-US")}`);
    fill(st.grid, tokens.length ? tokens.map((t) => badgeCard({ id: t.id, metadata: t.metadata, ownerName: ctx.nameOf(t.owner), onClick: () => openBadge(ctx, t) }))
      : emptyState({ ic: "image", title: "Nothing here yet", text: "No badge matches this filter." }));
    const avail = availableArtworks(ctx.store);
    fill(st.available, avail.length ? avail.map((a) => badgeCard({ metadata: a.metadata,
      action: h("a", { class: "btn small primary", href: `#/mint?art=${encodeURIComponent(a.id)}`, onClick: (e) => e.stopPropagation() }, "Mint this"),
      onClick: () => ctx.navigate(`#/mint?art=${encodeURIComponent(a.id)}`) }))
      : emptyState({ ic: "sparkles", title: "No unminted artwork", text: "Generate one with Stable Diffusion in the AI Studio." }));
  },
};
