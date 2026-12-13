"""Build the Arabic report: الإصلاحات 2."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"
BUILD = REPORTS / "build"

def split_html(raw):
    cover = re.search(r"<!--COVER-->([\s\S]*?)<!--/COVER-->", raw)
    head = re.search(r"<head>[\s\S]*?</head>", raw).group(0)
    return (
        f'<!doctype html><html lang="ar" dir="rtl">{head}<body data-cover>{cover.group(1)}</body></html>',
        f'<!doctype html><html lang="ar" dir="rtl">{head}<body>{raw[:cover.start()]}{raw[cover.end():]}</body></html>',
    )

def render(browser, html, path, footer=False):
    source = BUILD / f"{path.stem}.html"
    source.write_text(html, encoding="utf-8")
    page = browser.new_page()
    page.goto(source.as_uri(), wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    options = {"path": str(path), "format": "A4", "print_background": True}
    if footer:
        options.update({"display_header_footer": True, "header_template": "<div></div>", "footer_template": '<div dir="rtl" style="width:100%;padding:0 18mm;font:8px Arial;color:#64748b;display:flex;justify-content:space-between"><span>الإصلاحات 2 - PortunusCOIN × SentientNodes</span><span>صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span></div>', "margin": {"top":"18mm","bottom":"18mm","left":"18mm","right":"18mm"}})
    else: options["margin"] = {"top":"0","bottom":"0","left":"0","right":"0"}
    page.pdf(**options)
    page.close()

def main():
    BUILD.mkdir(exist_ok=True)
    cover, body = split_html((REPORTS / "templates" / "fixes_2_ar.html").read_text(encoding="utf-8"))
    cp, bp = BUILD / "fixes_2_cover.pdf", BUILD / "fixes_2_body.pdf"
    output = REPORTS / "الإصلاحات 2.pdf"
    with sync_playwright() as p:
        b = p.chromium.launch()
        render(b, cover, cp)
        render(b, body, bp, True)
        b.close()
    writer = PdfWriter()
    for part in (cp, bp):
        for page in PdfReader(str(part)).pages: writer.add_page(page)
    writer.add_metadata({"/Title":"الإصلاحات 2 - PortunusCOIN × SentientNodes", "/Subject":"تقرير تنفيذ الإصلاحات والنشر المحلي"})
    with output.open("wb") as f: writer.write(f)
    cp.unlink(missing_ok=True); bp.unlink(missing_ok=True)
    print(f"SUCCESS: {output} ({len(PdfReader(str(output)).pages)} pages)")

if __name__ == "__main__": main()
