from pathlib import Path
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter
from build_fixes_2_pdf import ROOT, REPORTS, BUILD, split_html, render

def main():
    BUILD.mkdir(exist_ok=True)
    cover, body = split_html((REPORTS / "templates" / "fixes_3_ar.html").read_text(encoding="utf-8"))
    cp, bp = BUILD / "fixes_3_cover.pdf", BUILD / "fixes_3_body.pdf"
    out = REPORTS / "الإصلاحات 3.pdf"
    with sync_playwright() as p:
        b=p.chromium.launch(); render(b, cover, cp); render(b, body, bp, True); b.close()
    w=PdfWriter()
    for part in (cp,bp):
        for page in PdfReader(str(part)).pages: w.add_page(page)
    w.add_metadata({"/Title":"الإصلاحات 3 - PortunusCOIN × SentientNodes"})
    with out.open("wb") as f: w.write(f)
    cp.unlink(missing_ok=True); bp.unlink(missing_ok=True)
    print(f"SUCCESS: {out} ({len(PdfReader(str(out)).pages)} pages)")
if __name__ == "__main__": main()
