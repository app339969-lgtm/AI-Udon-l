"""Export the visual SVG Infographic User Manual from index.html to high-DPI PNG files."""

from __future__ import annotations

import base64
import functools
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_dashboard_e2e as v

OUT_PNG_REPORTS = r"C:\Ai-udon l\reports\P04_Infographic_User_Manual.png"
OUT_PNG_PUBLIC = r"C:\Ai-udon l\public\P04_Infographic_User_Manual.png"


def export_infographic() -> dict:
    browser_exe = v.find_browser()
    http_port = v.free_port()
    cdp_port = v.free_port()
    handler = functools.partial(v.QuietHandler, directory=v.PUBLIC_DIR)
    server = v.ThreadingServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    user_data_dir = tempfile.mkdtemp(prefix="ai_udon_info_")
    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--disable-gpu",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1600,1000",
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
            cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{http_port}/index.html"})
            v.wait_until(cdp, "window.__dashboardReady === true", timeout=15.0)
            svg_markup = cdp.eval_js("document.getElementById('infographicPosterSvg').outerHTML")

            # Replace body with full-bleed 1280x720 infographic so sticky chrome cannot clip it
            cdp.call("Emulation.setDeviceMetricsOverride", {
                "width": 1280, "height": 720, "deviceScaleFactor": 2, "mobile": False
            })
            cdp.eval_js(
                "document.body.innerHTML = '';"
                "document.body.style.margin = '0';"
                "document.body.style.padding = '0';"
                "document.body.style.background = '#ffffff';"
                f"document.body.innerHTML = {json.dumps(svg_markup)};"
                "const s = document.querySelector('svg');"
                "s.style.width = '1280px'; s.style.height = '720px'; s.style.display = 'block';"
            )
            cdp.eval_js("document.fonts ? document.fonts.ready : true")
            time.sleep(0.25)

            shot = cdp.call("Page.captureScreenshot", {
                "format": "png",
                "fromSurface": True,
                "clip": {"x": 0, "y": 0, "width": 1280, "height": 720, "scale": 1},
            })
            png_bytes = base64.b64decode(shot["data"])
            assert png_bytes.startswith(b"\x89PNG\r\n\x1a\n"), "Invalid PNG header"
            for dest in (OUT_PNG_REPORTS, OUT_PNG_PUBLIC):
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, "wb") as fp:
                    fp.write(png_bytes)
            return {
                "png_reports": OUT_PNG_REPORTS,
                "png_public": OUT_PNG_PUBLIC,
                "bytes": len(png_bytes),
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
    print(json.dumps(export_infographic(), ensure_ascii=False, indent=2))
