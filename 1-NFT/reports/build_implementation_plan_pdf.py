"""Build the detailed Arabic implementation plan PDF."""
import html
import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"
BUILD = REPORTS / "build"


def render(template: Path, cfg: dict):
    raw = template.read_text(encoding="utf-8")
    values = {**cfg.get("shared", {}), **cfg.get("ar", {})}
    raw = re.sub(r"\{\{cfg\.(\w+)\}\}", lambda m: str(values.get(m.group(1), m.group(0))), raw)
    match = re.search(r"<!--COVER-->([\s\S]*?)<!--/COVER-->", raw)
    if not match:
        raise ValueError("missing cover")
    head = re.search(r"<head>[\s\S]*?</head>", raw).group(0)
    cover = f'<!DOCTYPE html><html lang="ar" dir="rtl">{head}<body data-cover>{match.group(1)}</body></html>'
    body = f'<!DOCTYPE html><html lang="ar" dir="rtl">{head}<body>{raw[:match.start()]}{raw[match.end():]}</body></html>'
    return cover, body


def pdf(browser, source: str, output: Path, footer: bool):
    html_file = BUILD / f"{output.stem}.html"
    html_file.write_text(source, encoding="utf-8")
    page = browser.new_page()
    page.goto(html_file.as_uri(), wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    options = {"path": str(output), "format": "A4", "print_background": True}
    if footer:
        title = html.escape("خطة التنفيذ التفصيلية لمعالجة المخاطر - PortunusCOIN × SentientNodes")
        options.update({
            "display_header_footer": True, "header_template": "<div></div>",
            "footer_template": f'<div dir="rtl" style="width:100%;padding:0 18mm;font:8px Noto Kufi Arabic,Arial;color:#64748b;display:flex;justify-content:space-between"><span>{title}</span><span>صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span></div>',
            "margin": {"top": "18mm", "bottom": "18mm", "left": "18mm", "right": "18mm"},
        })
    else:
        options["margin"] = {"top": "0", "bottom": "0", "left": "0", "right": "0"}
    page.pdf(**options)
    page.close()


def main():
    BUILD.mkdir(exist_ok=True)
    cfg = json.loads((REPORTS / "report_config.json").read_text(encoding="utf-8"))
    cover, body = render(REPORTS / "templates" / "implementation_plan_ar.html", cfg)
    cover_pdf, body_pdf = BUILD / "implementation_cover.pdf", BUILD / "implementation_body.pdf"
    final = REPORTS / "IMPLEMENTATION_PLAN_AR.pdf"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        pdf(browser, cover, cover_pdf, False)
        pdf(browser, body, body_pdf, True)
        browser.close()
    writer = PdfWriter()
    for part in (cover_pdf, body_pdf):
        for page in PdfReader(str(part)).pages:
            writer.add_page(page)
    writer.add_metadata({"/Title": "خطة التنفيذ التفصيلية لمعالجة مخاطر PortunusCOIN × SentientNodes", "/Author": cfg["ar"]["student_name"], "/Subject": "خطة تقنية لمعالجة العقود الذكية والخادم وخط الذكاء الاصطناعي"})
    with final.open("wb") as stream:
        writer.write(stream)
    cover_pdf.unlink(missing_ok=True)
    body_pdf.unlink(missing_ok=True)
    print(f"SUCCESS: {final} ({len(PdfReader(str(final)).pages)} pages)")


if __name__ == "__main__":
    main()
