"""
Builds the two project reports (English + Arabic) as PDF.

    python reports/build_reports.py            # both languages
    python reports/build_reports.py en         # one language

Edit reports/report_config.json (student name, university, ...) and run again.

How it works
  * templates/report_<lang>.html is plain HTML with a few placeholders:
      {{cfg.key}}                      value from report_config.json (language section, then "shared")
      {{m.<node>.<field>}}             value from ai-pipeline/output/manifest.json
      {{fig:<id>}}                     number of the <figure id="<id>">
      <!--CODE path lang-->            full, syntax-highlighted source listing
      <!--EXCERPT path lang | start--> one function/block starting at the line containing `start`
      <!--TOC--> <!--LOF--> <!--TXTABLE-->  generated table of contents / list of figures / tx table
  * The cover (between <!--COVER--> and <!--/COVER-->) is printed without header/footer.
  * Page numbers of the TOC/LOF come from a first render: invisible markers are placed in
    every heading and caption, the PDF text is searched for them, then the final PDF is rendered.
Requires: playwright (with Chromium), pypdf.
"""

import html
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"
TEMPLATES = REPORTS / "templates"
BUILD = REPORTS / "build"

LABELS = {
    "en": {"figure": "Figure", "page": "Page", "of": "of",
           "tx_head": ["Block", "Sender", "Contract", "Action", "Gas used", "Status"],
           "status": {"success": "success", "reverted": "reverted"}},
    "ar": {"figure": "الشكل", "page": "صفحة", "of": "من",
           "tx_head": ["الكتلة", "المُرسِل", "العقد", "العملية", "الغاز المستهلك", "الحالة"],
           "status": {"success": "ناجحة", "reverted": "مُلغاة (revert)"},
           "roles": {"University Admin": "مسؤول الجامعة", "Student Alice": "الطالبة أليس",
                     "Student Bob": "الطالب بوب", "AI Oracle": "أوراكل الذكاء الاصطناعي"}},
}

# --------------------------------------------------------------------------- code highlighting
SOL_KW = ("pragma solidity import from contract interface is function constructor event error modifier "
          "returns return if else for while emit revert require external public internal private view pure "
          "payable memory calldata storage immutable constant override virtual using new true false mapping "
          "struct enum indexed").split()
SOL_TY = "address uint256 uint8 uint int256 bool string bytes bytes4 bytes7 bytes32".split()
PY_KW = ("def class import from return if elif else for in with as try except raise not and or None True "
         "False lambda while pass is").split()

TOKEN_RES = {
    "solidity": re.compile(
        r"(?P<com>/\*[\s\S]*?\*/|//[^\n]*)|(?P<str>\"(?:\\.|[^\"\\])*\")|(?P<num>\b0x[0-9a-fA-F]+\b|\b\d[\d_]*(?:\.\d+)?(?:e\d+)?\b)"
        r"|(?P<kw>\b(?:" + "|".join(SOL_KW) + r")\b)|(?P<ty>\b(?:" + "|".join(SOL_TY) + r")\b)"),
    "python": re.compile(
        r"(?P<com>#[^\n]*)|(?P<str>\"\"\"[\s\S]*?\"\"\"|f?\"(?:\\.|[^\"\\\n])*\"|f?'(?:\\.|[^'\\\n])*')"
        r"|(?P<num>\b\d[\d_]*(?:\.\d+)?\b)|(?P<kw>\b(?:" + "|".join(PY_KW) + r")\b)"),
    "json": re.compile(r"(?P<key>\"(?:\\.|[^\"\\])*\"(?=\s*:))|(?P<str>\"(?:\\.|[^\"\\])*\")|(?P<num>-?\b\d+(?:\.\d+)?\b)|(?P<kw>\b(?:true|false|null)\b)"),
}


def highlight(code: str, lang: str, first_line: int = 1, extra_class: str = "") -> str:
    rx = TOKEN_RES[lang]
    tokens, pos = [], 0
    for m in rx.finditer(code):
        if m.start() > pos:
            tokens.append((None, code[pos:m.start()]))
        tokens.append((m.lastgroup, m.group()))
        pos = m.end()
    tokens.append((None, code[pos:]))
    lines, cur = [], []
    for cls, text in tokens:
        parts = text.split("\n")
        for i, part in enumerate(parts):
            if i:
                lines.append("".join(cur)); cur = []
            if part:
                esc = html.escape(part)
                cur.append(f'<span class="tk-{cls}">{esc}</span>' if cls else esc)
    lines.append("".join(cur))
    while lines and lines[-1] == "":
        lines.pop()
    body = "".join(f'<span class="ln">{l or " "}</span>' for l in lines)
    return f'<pre class="code {extra_class}" style="counter-reset: ln {first_line - 1}"><code>{body}</code></pre>'


def excerpt(path: Path, start: str):
    lines = path.read_text(encoding="utf-8").split("\n")
    i0 = next(i for i, l in enumerate(lines) if start in l)
    depth, seen, i = 0, False, i0
    while i < len(lines):
        depth += lines[i].count("{") - lines[i].count("}")
        seen = seen or "{" in lines[i]
        if seen and depth <= 0:
            break
        i += 1
    block = lines[i0:i + 1]
    indent = min(len(l) - len(l.lstrip()) for l in block if l.strip())
    return "\n".join(l[indent:] for l in block), i0 + 1


# --------------------------------------------------------------------------- template rendering
def render(lang: str, cfg: dict, manifest: dict, txdata: dict, pages: dict | None):
    src = (TEMPLATES / f"report_{lang}.html").read_text(encoding="utf-8")
    L = LABELS[lang]

    def cfg_value(m):
        key = m.group(1)
        return html.escape(str(cfg.get(lang, {}).get(key, cfg.get("shared", {}).get(key, f"[{key}]"))))
    src = re.sub(r"\{\{cfg\.([\w]+)\}\}", cfg_value, src)
    src = re.sub(r"\{\{m\.([\w-]+)\.([\w]+)\}\}", lambda m: html.escape(str(manifest[m.group(1)][m.group(2)])), src)

    src = re.sub(r"<!--CODE (\S+) (\w+)-->",
                 lambda m: highlight((ROOT / m.group(1)).read_text(encoding="utf-8"), m.group(2), 1, "full"), src)

    def do_excerpt(m):
        code, first = excerpt(ROOT / m.group(1), m.group(3).strip())
        return highlight(code, m.group(2), first)
    src = re.sub(r"<!--EXCERPT (\S+) (\w+) \|(.+?)-->", do_excerpt, src)

    # Figures: number them and write the label into the caption.
    fig_ids = re.findall(r'<figure[^>]*\bid="([\w-]+)"', src)
    fig_no = {fid: i + 1 for i, fid in enumerate(fig_ids)}
    src = re.sub(r"\{\{fig:([\w-]+)\}\}", lambda m: str(fig_no[m.group(1)]), src)
    captions = []

    def number_caption(m):
        fid = m.group(1)
        cap = m.group(3)
        captions.append((fid, re.sub(r"<[^>]+>", "", cap).strip()))
        marker = f'<span class="pgm">@@F{fid}@@</span>' if pages is None else ""
        return (f'{m.group(0)[:m.start(2) - m.start(0)]}<figcaption>{marker}<b>{L["figure"]} {fig_no[fid]}.</b> '
                f'{cap}</figcaption>')
    src = re.sub(r'<figure[^>]*\bid="([\w-]+)"[^>]*>[\s\S]*?(<figcaption>)([\s\S]*?)</figcaption>', number_caption, src)

    # Headings for the TOC (h2 = chapter, h3 = section), skipping class="no-toc".
    heads = []

    def mark_heading(m):
        lvl, attrs, text = m.group(1), m.group(2), m.group(3)
        if "no-toc" in attrs:
            return m.group(0)
        hid = re.search(r'id="([\w-]+)"', attrs).group(1)
        heads.append((lvl, hid, re.sub(r"<[^>]+>", "", text).strip()))
        marker = f'<span class="pgm">@@H{hid}@@</span>' if pages is None else ""
        return f"<h{lvl}{attrs}>{marker}{text}</h{lvl}>"
    src = re.sub(r"<h([23])(\s[^>]*)>([\s\S]*?)</h\1>", mark_heading, src)

    def page_of(key):
        return str(pages.get(key, "")) if pages else "00"
    toc = "".join(
        f'<div class="toc-row toc-{lvl}"><a href="#{hid}">{html.escape(text)}</a><span class="dots"></span>'
        f'<span class="pg">{page_of("H" + hid)}</span></div>' for lvl, hid, text in heads)
    lof = "".join(
        f'<div class="toc-row toc-3"><a href="#{fid}">{L["figure"]} {fig_no[fid]}. {html.escape(text)}</a>'
        f'<span class="dots"></span><span class="pg">{page_of("F" + fid)}</span></div>' for fid, text in captions)
    src = src.replace("<!--TOC-->", f'<div class="toc">{toc}</div>').replace("<!--LOF-->", f'<div class="toc lof">{lof}</div>')

    roles = L.get("roles", {})
    rows = "".join(
        f"<tr><td>{t['block']}</td><td>{html.escape(roles.get(t['from'], t['from']))}</td><td>{t['contract']}</td>"
        f"<td><code>{t['action']}</code></td><td class='num'>{t['gasUsed']:,}</td>"
        f"<td class='{t['status']}'>{L['status'][t['status']]}</td></tr>" for t in txdata["transactions"])
    head = "".join(f"<th>{h}</th>" for h in L["tx_head"])
    src = src.replace("<!--TXTABLE-->", f'<table class="data tx"><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>')

    cover = re.search(r"<!--COVER-->([\s\S]*?)<!--/COVER-->", src).group(1)
    body = src.replace(re.search(r"<!--COVER-->[\s\S]*?<!--/COVER-->", src).group(0), "")
    head_html = src[: src.index("<body")]
    body_tag = re.search(r"<body[^>]*>", src).group(0)
    cover_html = head_html + body_tag.replace("<body", '<body data-cover="1"') + cover + "</body></html>"
    return cover_html, body


def footer(lang: str, cfg: dict) -> str:
    L = LABELS[lang]
    title = html.escape(cfg["shared"]["short_title"])
    direction = "rtl" if lang == "ar" else "ltr"
    font = "'Segoe UI', Tahoma, Arial, sans-serif"
    return (f'<div dir="{direction}" style="width:100%; font-family:{font}; font-size:8px; color:#64748b; '
            f'padding:0 18mm; display:flex; justify-content:space-between;">'
            f'<span>{title}</span><span>{L["page"]} <span class="pageNumber"></span> {L["of"]} '
            f'<span class="totalPages"></span></span></div>')


def print_pdf(browser, html_text: str, out: Path, lang: str, cfg: dict, with_footer: bool):
    tmp = BUILD / (out.stem + ".html")
    tmp.write_text(html_text, encoding="utf-8")
    page = browser.new_page()
    page.goto(tmp.as_uri(), wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(500)
    families = ["Inter", "Source Serif 4", "JetBrains Mono"] + (["Noto Naskh Arabic", "Noto Kufi Arabic"] if lang == "ar" else [])
    missing = page.evaluate("""async fs => {
        const sample = f => f.includes('Arabic') ? 'عربي' : 'Aa';
        await Promise.all(fs.map(f => document.fonts.load(`12px "${f}"`, sample(f))));
        return fs.filter(f => !document.fonts.check(`12px "${f}"`, sample(f)));
    }""", families)
    if missing:
        raise RuntimeError(f"fonts not loaded: {missing}")
    opts = dict(path=str(out), format="A4", print_background=True, prefer_css_page_size=False)
    if with_footer:
        opts.update(display_header_footer=True, header_template="<div></div>", footer_template=footer(lang, cfg),
                    margin={"top": "18mm", "bottom": "18mm", "left": "18mm", "right": "18mm"})
    else:
        opts.update(margin={"top": "0", "bottom": "0", "left": "0", "right": "0"})
    page.pdf(**opts)
    page.close()


def find_markers(pdf: Path) -> dict:
    pages = {}
    for i, p in enumerate(PdfReader(str(pdf)).pages):
        for key in re.findall(r"@@([HF][\w-]+?)@@", p.extract_text() or ""):
            pages.setdefault(key, i + 1)
    return pages


def build(lang: str, browser):
    cfg = json.loads((REPORTS / "report_config.json").read_text(encoding="utf-8"))
    manifest = json.loads((ROOT / "ai-pipeline" / "output" / "manifest.json").read_text(encoding="utf-8"))
    txdata = json.loads((REPORTS / "data" / "ganache-transactions.json").read_text(encoding="utf-8"))
    BUILD.mkdir(exist_ok=True)

    # Pass 1: markers -> page numbers.  Pass 2: final layout (markers removed, same flow).
    _, body1 = render(lang, cfg, manifest, txdata, None)
    pass1 = BUILD / f"pass1_{lang}.pdf"
    print_pdf(browser, body1, pass1, lang, cfg, with_footer=True)
    pages = find_markers(pass1)
    cover, body = render(lang, cfg, manifest, txdata, pages)
    cover_pdf, body_pdf = BUILD / f"cover_{lang}.pdf", BUILD / f"body_{lang}.pdf"
    print_pdf(browser, cover, cover_pdf, lang, cfg, with_footer=False)
    print_pdf(browser, body, body_pdf, lang, cfg, with_footer=True)

    final = REPORTS / cfg[lang]["output_file"]
    writer = PdfWriter()
    for part in (cover_pdf, body_pdf):
        for p in PdfReader(str(part)).pages:
            writer.add_page(p)
    writer.add_metadata({"/Title": cfg[lang]["title"], "/Author": cfg[lang]["student_name"],
                         "/Subject": cfg[lang]["module"], "/Keywords": "Blockchain, ERC-20, ERC-721, IPFS, Generative AI"})
    with open(final, "wb") as f:
        writer.write(f)
    for tmp in (pass1, cover_pdf, body_pdf):
        tmp.unlink(missing_ok=True)
    missing = [k for k in re.findall(r"@@([HF][\w-]+?)@@", body1) if k not in pages]
    n = len(PdfReader(str(final)).pages)
    print(f"[{lang}] {final.name}: {n} pages, {final.stat().st_size / 1e6:.1f} MB"
          + (f", page numbers not found for: {missing}" if missing else ""))


if __name__ == "__main__":
    langs = sys.argv[1:] or ["en", "ar"]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for lang in langs:
            build(lang, browser)
        browser.close()
