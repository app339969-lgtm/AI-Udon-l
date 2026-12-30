"""Export public/slides.html to an exact 15-page 16:9 widescreen PDF via headless Chrome."""

from __future__ import annotations

import base64
import functools
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_dashboard_e2e as v

OUT_PDF_REPORTS = r"C:\Ai-udon l\reports\P04_Presentation_16x9.pdf"
OUT_PDF_PUBLIC = r"C:\Ai-udon l\public\P04_Presentation_16x9.pdf"


def count_pdf_pages(raw: bytes) -> int:
    """Count leaf Page objects in uncompressed/standard Chrome PDF output."""
    text = raw.decode("latin1", errors="ignore")
    # Chrome Skia PDF writes `/Type /Page` (not `/Pages`) per leaf page
    return len(re.findall(r"/Type\s*/Page\b(?!s)", text))


def export_slides_pdf() -> dict:
    browser_exe = v.find_browser()
    http_port = v.free_port()
    cdp_port = v.free_port()
    handler = functools.partial(v.QuietHandler, directory=v.PUBLIC_DIR)
    server = v.ThreadingServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    user_data_dir = tempfile.mkdtemp(prefix="ai_udon_pdf_")
    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--disable-gpu",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1280,720",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/version", timeout=1).read()
                break
            except Exception:
                time.sleep(0.1)

        cdp = v.open_new_tab(cdp_port, "about:blank")
        try:
            cdp.call("Page.enable")
            cdp.call("Runtime.enable")
            cdp.call("Emulation.setDeviceMetricsOverride", {
                "width": 1280, "height": 720, "deviceScaleFactor": 2, "mobile": False
            })
            cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{http_port}/slides.html"})
            v.wait_until(cdp, "window.__slidesReady === true", timeout=15.0)

            # Wait for web fonts (if online) then switch to print media at 1280px wide so all 5 charts fill 100% width
            cdp.eval_js("document.fonts ? document.fonts.ready : true")
            cdp.eval_js("document.getElementById('toggleDeckModeBtn').click()")
            cdp.call("Emulation.setEmulatedMedia", {"media": "print"})
            time.sleep(0.2)
            cdp.eval_js(
                "document.querySelectorAll('.slide-chart').forEach(el => { "
                "const inst = window.echarts && echarts.getInstanceByDom(el); "
                "if (inst) inst.resize(); });"
            )
            time.sleep(0.4)

            res = cdp.call("Page.printToPDF", {
                "landscape": False,
                "displayHeaderFooter": False,
                "printBackground": True,
                "preferCSSPageSize": True,
                "marginTop": 0,
                "marginBottom": 0,
                "marginLeft": 0,
                "marginRight": 0,
                "scale": 1.0,
            })
            pdf_bytes = base64.b64decode(res["data"])
            assert pdf_bytes.startswith(b"%PDF-"), "Invalid PDF header"
            pages = count_pdf_pages(pdf_bytes)
            assert pages == 15, f"Expected 15 PDF pages, got {pages}"

            for dest in (OUT_PDF_REPORTS, OUT_PDF_PUBLIC):
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, "wb") as fp:
                    fp.write(pdf_bytes)

            return {
                "pdf_reports": OUT_PDF_REPORTS,
                "pdf_public": OUT_PDF_PUBLIC,
                "bytes": len(pdf_bytes),
                "pages": pages,
            }
        finally:
            cdp.close()
    finally:
        server.shutdown()
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    print(json.dumps(export_slides_pdf(), ensure_ascii=False, indent=2))
