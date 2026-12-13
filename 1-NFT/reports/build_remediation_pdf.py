"""
Builds the Remediation & Solutions Guide (Arabic) as a professional PDF.
Uses Playwright and pypdf with exact same fonts, styles, and cover aesthetics.

Usage:
    python reports/build_remediation_pdf.py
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


def footer(cfg: dict) -> str:
    title = html.escape("دليل المعالجة الهندسية والبرمجية — PortunusCOIN × SentientNodes")
    font = "'Noto Kufi Arabic', 'Segoe UI', Tahoma, Arial, sans-serif"
    return (
        f'<div dir="rtl" style="width:100%; font-family:{font}; font-size:8px; color:#64748b; '
        f'padding:0 18mm; display:flex; justify-content:space-between;">'
        f'<span>{title}</span><span>صفحة <span class="pageNumber"></span> من '
        f'<span class="totalPages"></span></span></div>'
    )


def print_pdf(browser, html_text: str, out: Path, with_footer: bool, cfg: dict):
    tmp = BUILD / (out.stem + ".html")
    tmp.write_text(html_text, encoding="utf-8")
    page = browser.new_page()
    page.goto(tmp.as_uri(), wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(500)
    families = ["Inter", "Source Serif 4", "JetBrains Mono", "Noto Naskh Arabic", "Noto Kufi Arabic"]
    page.evaluate("""async fs => {
        const sample = f => f.includes('Arabic') ? 'عربي' : 'Aa';
        await Promise.all(fs.map(f => document.fonts.load(`12px "${f}"`, sample(f))));
    }""", families)

    opts = dict(path=str(out), format="A4", print_background=True, prefer_css_page_size=False)
    if with_footer:
        opts.update(
            display_header_footer=True,
            header_template="<div></div>",
            footer_template=footer(cfg),
            margin={"top": "18mm", "bottom": "18mm", "left": "18mm", "right": "18mm"},
        )
    else:
        opts.update(margin={"top": "0", "bottom": "0", "left": "0", "right": "0"})
    page.pdf(**opts)
    page.close()


def render_html(template_path: Path, cfg: dict):
    raw = template_path.read_text(encoding="utf-8")
    ar_cfg = {**cfg.get("shared", {}), **cfg.get("ar", {})}

    def repl(m):
        k = m.group(1).strip()
        return str(ar_cfg.get(k, m.group(0)))

    filled = re.sub(r"\{\{cfg\.(\w+)\}\}", repl, raw)

    # Separate cover from body
    cover_match = re.search(r"<!--COVER-->([\s\S]*?)<!--/COVER-->", filled)
    if not cover_match:
        raise ValueError("Cover section <!--COVER-->...<!--/COVER--> not found")

    cover_inner = cover_match.group(1)
    body_inner = filled[:cover_match.start()] + filled[cover_match.end():]

    head_match = re.search(r"<head>[\s\S]*?</head>", filled)
    head = head_match.group(0) if head_match else ""

    cover_html = (
        f'<!DOCTYPE html><html lang="ar" dir="rtl">{head}'
        f'<body data-cover style="margin:0;padding:0;">{cover_inner}</body></html>'
    )
    body_html = (
        f'<!DOCTYPE html><html lang="ar" dir="rtl">{head}'
        f'<body>{body_inner}</body></html>'
    )
    return cover_html, body_html


def build():
    cfg = json.loads((REPORTS / "report_config.json").read_text(encoding="utf-8"))
    BUILD.mkdir(exist_ok=True)
    template = TEMPLATES / "remediation_guide_ar.html"
    cover_html, body_html = render_html(template, cfg)

    cover_pdf = BUILD / "remediation_cover.pdf"
    body_pdf = BUILD / "remediation_body.pdf"
    final_pdf = REPORTS / "REMEDIATION_GUIDE_AR.pdf"

    with sync_playwright() as p:
        browser = p.chromium.launch()
        print("[1/3] Rendering remediation cover page...")
        print_pdf(browser, cover_html, cover_pdf, with_footer=False, cfg=cfg)
        print("[2/3] Rendering remediation guide body...")
        print_pdf(browser, body_html, body_pdf, with_footer=True, cfg=cfg)
        browser.close()

    print("[3/3] Merging and setting PDF metadata...")
    writer = PdfWriter()
    for part in (cover_pdf, body_pdf):
        for page in PdfReader(str(part)).pages:
            writer.add_page(page)

    writer.add_metadata({
        "/Title": "دليل المعالجة الهندسية والبرمجية الشاملة — PortunusCOIN × SentientNodes",
        "/Author": cfg.get("ar", {}).get("student_name", "ماهر محمد"),
        "/Subject": "دليل حلول وإصلاحات العقود الذكية وخط الذكاء الاصطناعي والخادم ودعم RTL",
        "/Keywords": "Remediation, Solutions, EIP-712, Soulbound SBT, Sybil Protection, FastAPI, RTL, Blockchain",
    })

    with open(final_pdf, "wb") as f:
        writer.write(f)

    # Cleanup temporary pdfs
    cover_pdf.unlink(missing_ok=True)
    body_pdf.unlink(missing_ok=True)

    n_pages = len(PdfReader(str(final_pdf)).pages)
    size_mb = final_pdf.stat().st_size / (1024 * 1024)
    print(f"\nSUCCESS: Generated {final_pdf.name} ({n_pages} pages, {size_mb:.2f} MB)")
    print(f"Location: {final_pdf}")


if __name__ == "__main__":
    build()
