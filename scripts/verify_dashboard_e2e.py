"""Real headless Chrome E2E & 3-trial performance verifier for AI-Udon-l P04 Dashboard.

Uses Python standard library only (http.server + raw RFC-6455 WebSocket CDP client)
to measure Criterion 3.5.6 A (<= 3,000 ms) and B (<= 1,000 ms), verify zero
console/network errors, check all charts/KPIs/filters/exports/empty states,
and verify layout width at 1366x768 and 1920x1080.
"""

from __future__ import annotations

import base64
import functools
import hashlib
import http.server
import json
import os
import socket
import socketserver
import statistics
import struct
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request

PUBLIC_DIR = r"C:\Ai-udon l\public"
RESULTS_JSON = r"C:\Ai-udon l\reports\p04_e2e_benchmark.json"

CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def find_browser() -> str:
    for path in CHROME_CANDIDATES:
        if os.path.exists(path):
            return path
    raise FileNotFoundError("Neither Google Chrome nor Microsoft Edge was found.")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass

    def address_string(self) -> str:
        return self.client_address[0]


class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True

    def handle_error(self, request: object, client_address: object) -> None:
        pass


class MiniCDP:
    """Minimal RFC-6455 WebSocket client for Chrome DevTools Protocol."""

    def __init__(self, ws_url: str) -> None:
        parsed = urllib.parse.urlparse(ws_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 80
        path = parsed.path or "/"
        self.sock = socket.create_connection((host, port), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("WebSocket handshake failed")
            buf += chunk
        header_end = buf.index(b"\r\n\r\n") + 4
        self._rx = bytearray(buf[header_end:])
        self._msg_id = 0
        self.events: list[dict] = []

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass

    def _recv_exact(self, n: int) -> bytes:
        while len(self._rx) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("WebSocket closed")
            self._rx.extend(chunk)
        out = bytes(self._rx[:n])
        del self._rx[:n]
        return out

    def _send_text(self, text: str) -> None:
        payload = text.encode("utf-8")
        mask = os.urandom(4)
        header = bytearray([0x81])
        ln = len(payload)
        if ln < 126:
            header.append(0x80 | ln)
        elif ln < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", ln))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", ln))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_message(self) -> dict:
        chunks = []
        while True:
            b1, b2 = self._recv_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            ln = b2 & 0x7F
            if ln == 126:
                ln = struct.unpack("!H", self._recv_exact(2))[0]
            elif ln == 127:
                ln = struct.unpack("!Q", self._recv_exact(8))[0]
            mask_key = self._recv_exact(4) if masked else b""
            data = self._recv_exact(ln)
            if masked:
                data = bytes(b ^ mask_key[i % 4] for i, b in enumerate(data))
            if opcode == 0x8:
                raise ConnectionError("WebSocket close frame received")
            if opcode == 0x9:  # ping -> pong
                self._send_pong(data)
                continue
            if opcode == 0xA:
                continue
            chunks.append(data)
            if fin:
                break
        return json.loads(b"".join(chunks).decode("utf-8"))

    def _send_pong(self, payload: bytes) -> None:
        mask = os.urandom(4)
        header = bytearray([0x8A, 0x80 | len(payload)]) + mask
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def call(self, method: str, params: dict | None = None) -> dict:
        self._msg_id += 1
        mid = self._msg_id
        self._send_text(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            msg = self._recv_message()
            if "id" in msg and msg["id"] == mid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error for {method}: {msg['error']}")
                return msg.get("result", {})
            self.events.append(msg)

    def eval_js(self, expr: str) -> object:
        res = self.call(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": True},
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")


def open_new_tab(cdp_port: int, url: str) -> MiniCDP:
    put_url = f"http://127.0.0.1:{cdp_port}/json/new?{urllib.parse.quote(url, safe='')}"
    req = urllib.request.Request(put_url, method="PUT")
    with urllib.request.urlopen(req, timeout=10) as resp:
        info = json.loads(resp.read().decode("utf-8"))
    return MiniCDP(info["webSocketDebuggerUrl"])


def wait_until(cdp: MiniCDP, js_cond: str, timeout: float = 10.0) -> None:
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        if cdp.eval_js(js_cond):
            return
        time.sleep(0.03)
    raise TimeoutError(f"Condition timed out: {js_cond}")


def run_e2e() -> dict:
    browser_exe = find_browser()
    http_port = free_port()
    cdp_port = free_port()
    handler = functools.partial(QuietHandler, directory=PUBLIC_DIR)
    server = ThreadingServer(("127.0.0.1", http_port), handler)
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    user_data_dir = tempfile.mkdtemp(prefix="ai_udon_e2e_")
    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--disable-gpu",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1366,768",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        # Wait for CDP HTTP endpoint
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/version", timeout=1).read()
                break
            except Exception:
                time.sleep(0.1)

        base_url = f"http://127.0.0.1:{http_port}"

        # Warm browser renderer once on about:blank so cold process startup isn't conflated with Trial 1
        warm_cdp = open_new_tab(cdp_port, "about:blank")
        try:
            warm_cdp.call("Runtime.enable")
            warm_cdp.eval_js("1 + 1")
        finally:
            warm_cdp.close()

        # 1. Criterion 3.5.6 A: 3 independent fresh loads under same cache condition (cold cache disabled=True)
        load_trials_ms: list[float] = []
        console_errors: list[str] = []
        failed_requests: list[str] = []

        for trial in range(3):
            cdp = open_new_tab(cdp_port, "about:blank")
            try:
                cdp.call("Page.enable")
                cdp.call("Runtime.enable")
                cdp.call("Network.enable")
                cdp.call("Network.setCacheDisabled", {"cacheDisabled": True})
                cdp.call("Emulation.setDeviceMetricsOverride", {
                    "width": 1366, "height": 768, "deviceScaleFactor": 1, "mobile": False
                })
                t0 = time.perf_counter()
                cdp.call("Page.navigate", {"url": f"{base_url}/index.html"})
                wait_until(cdp, "window.__dashboardReady === true", timeout=15.0)
                elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
                load_trials_ms.append(elapsed_ms)

                # Inspect events on final load
                if trial == 2:
                    # Wait briefly for any deferred paint
                    time.sleep(0.1)
                    for ev in cdp.events:
                        m = ev.get("method", "")
                        p = ev.get("params", {})
                        if m == "Runtime.exceptionThrown":
                            console_errors.append(str(p))
                        elif m == "Runtime.consoleAPICalled" and p.get("type") == "error":
                            console_errors.append(str(p.get("args")))
                        elif m == "Network.responseReceived":
                            st = p.get("response", {}).get("status", 200)
                            u = p.get("response", {}).get("url", "")
                            if st >= 400 and not u.endswith("favicon.ico"):
                                failed_requests.append(f"{st} {u}")

                    # Verify mandatory Login Gate on fresh load (every load/refresh) + Background Preload Ready
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is True, "Fresh load did not enforce auth-locked"
                    assert cdp.eval_js("document.getElementById('accountModal').hidden") is False, "Login modal hidden on fresh load"
                    assert cdp.eval_js("document.getElementById('closeAccountModalBtn').hidden") is True, "Gate close button should be hidden"
                    assert cdp.eval_js("document.getElementById('mainContainer').inert") is True, "Background should be inert until login"
                    assert cdp.eval_js("document.getElementById('loginPreloadStatus').classList.contains('is-ready')") is True, "Preload status not ready"

                    # Invalid password must keep gate locked and show Thai error
                    cdp.eval_js("document.getElementById('modalPass').value='wrongpass'; document.getElementById('loginSubmitBtn').click();")
                    assert cdp.eval_js("document.getElementById('modalLoginError').hidden") is False, "Expected login error on wrong password"
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is True, "Wrong password unlocked dashboard!"

                    # Test 1-click analyst fill + submit, then Logout, then Reload -> Login Gate must return!
                    cdp.eval_js("document.querySelector('[data-fill-account=\"analyst\"]').click(); document.getElementById('loginSubmitBtn').click();")
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is False, "Valid analyst login failed"
                    assert cdp.eval_js("document.getElementById('activeRolePill').textContent.includes('analyst')") is True
                    assert cdp.eval_js("document.getElementById('logoutBtn').hidden") is False

                    # Logout returns strictly to Login Gate
                    cdp.eval_js("document.getElementById('logoutBtn').click()")
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is True, "Logout did not re-lock screen"
                    assert cdp.eval_js("document.getElementById('mainContainer').inert") is True

                    # Full page reload must ALWAYS show Login Gate again (no sessionStorage skip)
                    cdp.call("Page.reload", {"ignoreCache": True})
                    wait_until(cdp, "window.__dashboardReady === true", timeout=15.0)
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is True, "Reload did not force Login Gate!"

                    # Re-login as default judge (pre-filled 1-click submit) to run dashboard benchmarks & checks
                    cdp.eval_js("document.getElementById('loginSubmitBtn').click()")
                    assert cdp.eval_js("document.body.classList.contains('auth-locked')") is False
                    assert cdp.eval_js("document.getElementById('mainContainer').inert") is False

                    # Verify KPI exact values
                    kpi_total = cdp.eval_js("document.getElementById('kpiTotalComplaints').textContent")
                    kpi_timely = cdp.eval_js("document.getElementById('kpiTimelyPct').textContent")
                    assert kpi_total == "19,988,450", f"Unexpected KPI total: {kpi_total}"
                    assert kpi_timely == "99.41%", f"Unexpected KPI timely: {kpi_timely}"

                    # Check canvas rendering on Overview (4 charts)
                    ov_canvases = cdp.eval_js(
                        "['chartTrend','chartProducts','chartCompanies','chartChannels']"
                        ".map(id => { const c = document.querySelector('#'+id+' canvas'); return c ? [c.width, c.height] : null; })"
                    )
                    assert all(c and c[0] > 0 and c[1] > 0 for c in ov_canvases), f"Broken overview canvas: {ov_canvases}"

                    # Criterion 3.5.6 B: 3-trial filter response timings
                    filter_trials_ms: list[float] = []
                    # Trial 1: Preset Credit Reporting
                    ft0 = time.perf_counter()
                    cdp.eval_js("document.querySelector('[data-preset=\"credit\"]').click()")
                    wait_until(cdp, "document.getElementById('kpiTotalComplaints').textContent === '14,247,451'")
                    filter_trials_ms.append(round((time.perf_counter() - ft0) * 1000, 1))

                    # Trial 2: Preset Timely=No
                    ft0 = time.perf_counter()
                    cdp.eval_js("document.querySelector('[data-preset=\"late\"]').click()")
                    wait_until(cdp, "document.getElementById('kpiTotalComplaints').textContent === '117,115'")
                    filter_trials_ms.append(round((time.perf_counter() - ft0) * 1000, 1))

                    # Trial 3: Reset back to All
                    ft0 = time.perf_counter()
                    cdp.eval_js("document.getElementById('resetFiltersBtn').click()")
                    wait_until(cdp, "document.getElementById('kpiTotalComplaints').textContent === '19,988,450'")
                    filter_trials_ms.append(round((time.perf_counter() - ft0) * 1000, 1))

                    # Verify Aurora Sidebar collapse/expand + Filter Tag Chips removal
                    assert cdp.eval_js("Boolean(document.getElementById('appSidebar'))") is True, "Missing collapsible #appSidebar"
                    cdp.eval_js("document.getElementById('sidebarToggleBtn').click()")
                    assert cdp.eval_js("document.body.classList.contains('sidebar-collapsed')") is True, "Sidebar did not collapse"
                    cdp.eval_js("document.getElementById('sidebarToggleBtn').click()")
                    assert cdp.eval_js("document.body.classList.contains('sidebar-collapsed')") is False, "Sidebar did not restore"

                    cdp.eval_js("document.querySelector('[data-preset=\"credit\"]').click()")
                    wait_until(cdp, "document.querySelectorAll('#activeFilterTags .filter-tag').length > 0")
                    cdp.eval_js("document.querySelector('#activeFilterTags .filter-tag-remove').click()")
                    wait_until(cdp, "document.getElementById('kpiTotalComplaints').textContent === '19,988,450'")

                    # Test Command Palette + Chart Focus Lightbox + Global WSN Toggle on Overview
                    cdp.eval_js("document.getElementById('toggleAllWsnBtn').click()")
                    assert cdp.eval_js("document.querySelector('.wsn-wrap').classList.contains('is-open')") is True, "Global WSN toggle did not expand drawers"
                    cdp.eval_js("document.getElementById('toggleAllWsnBtn').click()")
                    assert cdp.eval_js("document.querySelector('.wsn-wrap').classList.contains('is-open')") is False, "Global WSN toggle did not collapse drawers"

                    cdp.eval_js("document.querySelector('[data-focus-chart=\"chartProducts\"]').click()")
                    wait_until(cdp, "document.getElementById('chartFocusModal').hidden === false")
                    time.sleep(0.15)
                    focus_canvas = cdp.eval_js("(() => { const c = document.querySelector('#chartFocusCanvas canvas'); return c ? [c.width, c.height] : null; })()")
                    assert focus_canvas and focus_canvas[0] > 0 and focus_canvas[1] > 0, f"Focus lightbox chart failed to render: {focus_canvas}"
                    cdp.eval_js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
                    wait_until(cdp, "document.getElementById('chartFocusModal').hidden === true")

                    cdp.eval_js("document.getElementById('openCmdPaletteBtn').click()")
                    wait_until(cdp, "document.getElementById('commandPaletteModal').hidden === false")
                    cdp.eval_js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
                    wait_until(cdp, "document.getElementById('commandPaletteModal').hidden === true")

                    # Check EDA tab across 3 Segmented Sub-Groups (dist, corr, anom) & all 7 EDA charts + WSN strips
                    cdp.eval_js("document.querySelector('[data-tab=\"eda\"]').click()")
                    time.sleep(0.18)
                    assert cdp.eval_js("document.getElementById('tabBreadcrumbBar').hidden") is False
                    eda_wsn_ok = cdp.eval_js(
                        "['wsnStats','wsnHistPdays','wsnBoxplots','wsnHistYear','wsnStratified','wsnHeatmap','wsnScatter','wsnMissing','wsnNegDays']"
                        ".every(id => document.getElementById(id) && document.getElementById(id).textContent.includes('WHAT'))"
                    )
                    assert eda_wsn_ok, "Missing What->So What->Now What strip on EDA tab"

                    eda_dist = cdp.eval_js(
                        "['chartHistPdays','chartBoxplotBoth','chartHistYear']"
                        ".map(id => { const c = document.querySelector('#'+id+' canvas'); return c ? [c.width, c.height] : null; })"
                    )
                    assert all(c and c[0] > 0 and c[1] > 0 for c in eda_dist), f"Broken EDA dist canvas: {eda_dist}"

                    cdp.eval_js("document.querySelector('[data-eda-group=\"corr\"]').click()")
                    time.sleep(0.18)
                    eda_corr = cdp.eval_js(
                        "['chartStratified','chartHeatmap']"
                        ".map(id => { const c = document.querySelector('#'+id+' canvas'); return c ? [c.width, c.height] : null; })"
                    )
                    assert all(c and c[0] > 0 and c[1] > 0 for c in eda_corr), f"Broken EDA corr canvas: {eda_corr}"

                    cdp.eval_js("document.querySelector('[data-eda-group=\"anom\"]').click()")
                    time.sleep(0.18)
                    eda_anom = cdp.eval_js(
                        "['chartScatter','chartMissingPatterns']"
                        ".map(id => { const c = document.querySelector('#'+id+' canvas'); return c ? [c.width, c.height] : null; })"
                    )
                    assert all(c and c[0] > 0 and c[1] > 0 for c in eda_anom), f"Broken EDA anom canvas: {eda_anom}"

                    cdp.eval_js("document.querySelector('[data-eda-group=\"dist\"]').click()")

                    # Check Explorer tab + Unified Breadcrumb history back + Sample CSV + Empty State + Reset
                    cdp.eval_js("document.querySelector('[data-tab=\"explorer\"]').click()")
                    cdp.eval_js("document.getElementById('navBackBtn').click()")
                    assert cdp.eval_js("document.getElementById('tab-eda').hidden") is False, "Breadcrumb back button failed"
                    cdp.eval_js("document.querySelector('[data-tab=\"explorer\"]').click()")
                    cdp.eval_js("document.querySelector('[data-explorer-view=\"samples\"]').click()")
                    wait_until(cdp, "document.querySelectorAll('#explorerTbody tr').length === 15", timeout=5.0)
                    cdp.eval_js("const inp=document.getElementById('explorerSearchInput'); inp.value='ZZZZ_NO_MATCH'; inp.dispatchEvent(new Event('input'));")
                    wait_until(cdp, "document.getElementById('explorerEmptyState').hidden === false")
                    cdp.eval_js("document.getElementById('clearExplorerSearchBtn').click()")
                    wait_until(cdp, "document.getElementById('explorerEmptyState').hidden === true")

                    # Check Quality & Dictionary tab (15 columns)
                    cdp.eval_js("document.querySelector('[data-tab=\"quality\"]').click()")
                    dict_rows = cdp.eval_js("document.querySelectorAll('#dictTableBody tr').length")
                    assert dict_rows == 15, f"Expected 15 dict rows, got {dict_rows}"

                    # Confirm Slide & Infographic UI buttons/cards are removed from dashboard web app
                    has_removed_ui = cdp.eval_js(
                        "Boolean(document.querySelector('a[href=\"slides.html\"]') || "
                        "document.querySelector('a[href*=\"Presentation\"]') || "
                        "document.getElementById('openInfographicBtn') || "
                        "document.getElementById('infographicPosterSvg') || "
                        "document.querySelector('a[href*=\"Infographic\"]'))"
                    )
                    assert has_removed_ui is False, "Slide or Infographic UI still present in index.html!"

                    # Check Guide tab (now System Benchmark & Error State Simulator), in-app benchmark & state simulator
                    cdp.eval_js("document.querySelector('[data-tab=\"guide\"]').click()")
                    bm = cdp.eval_js("window.__runBenchmark()")
                    cdp.eval_js("document.getElementById('simErrorBtn').click()")
                    sim_ok = cdp.eval_js("document.getElementById('statePreviewBox').textContent.includes('ลองใหม่')")
                    assert sim_ok, "Error simulator failed"

                    # Layout horizontal overflow check + Monthly Trend year-range sync
                    cdp.eval_js("document.querySelector('[data-tab=\"overview\"]').click()")
                    cdp.eval_js("document.querySelector('[data-trend-mode=\"monthly\"]').click()")
                    cdp.eval_js("document.querySelector('[data-preset=\"surge\"]').click()")
                    surge_sub = cdp.eval_js("document.getElementById('trendChartSub').textContent")
                    assert "2023–2026" in surge_sub, f"Monthly trend did not sync with year filter: {surge_sub}"
                    cdp.eval_js("document.getElementById('resetFiltersBtn').click()")
                    cdp.eval_js("document.querySelector('[data-trend-mode=\"yearly\"]').click()")
                    overflow_1366 = cdp.eval_js("document.documentElement.scrollWidth > window.innerWidth")
                    cdp.call("Emulation.setDeviceMetricsOverride", {
                        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False
                    })
                    time.sleep(0.1)
                    overflow_1920 = cdp.eval_js("document.documentElement.scrollWidth > window.innerWidth")
                    assert not overflow_1366, "Horizontal overflow detected at 1366x768"
                    assert not overflow_1920, "Horizontal overflow detected at 1920x1080"
            finally:
                cdp.close()

        # 2. Verify slides.html (16:9 Presenter Stage + View-All + Notes + 5 Charts)
        cdp_slides = open_new_tab(cdp_port, "about:blank")
        try:
            cdp_slides.call("Page.enable")
            cdp_slides.call("Runtime.enable")
            cdp_slides.call("Page.navigate", {"url": f"{base_url}/slides.html"})
            wait_until(cdp_slides, "window.__slidesReady === true", timeout=10.0)
            pdf_btn_slides = cdp_slides.eval_js("Boolean(document.querySelector('a[href=\"P04_Presentation_16x9.pdf\"]'))")
            assert pdf_btn_slides, "Missing PDF download button on slides.html"
            cdp_slides.eval_js("document.getElementById('nextSlideBtn').click()")
            assert cdp_slides.eval_js("document.getElementById('slideCounter').textContent") == "2 / 15"
            cdp_slides.eval_js("document.getElementById('toggleNotesBtn').click()")
            assert cdp_slides.eval_js("document.getElementById('notesPanel').hidden") is False
            cdp_slides.eval_js("document.getElementById('toggleDeckModeBtn').click()")
            time.sleep(0.25)
            slide_canvases = cdp_slides.eval_js(
                "['slideChartTrend','slideChartProducts','slideChartStrat','slideChartHist','slideChartPerf']"
                ".map(id => { const c = document.querySelector('#'+id+' canvas'); return c ? [c.width, c.height] : null; })"
            )
            assert all(c and c[0] > 0 and c[1] > 0 for c in slide_canvases), f"Broken slide canvas: {slide_canvases}"
        finally:
            cdp_slides.close()

        with urllib.request.urlopen(f"{base_url}/P04_Presentation_16x9.pdf", timeout=5) as pdf_resp:
            assert pdf_resp.status == 200
            pdf_head = pdf_resp.read(8)
            assert pdf_head.startswith(b"%PDF-"), "Served file is not valid PDF"

        with urllib.request.urlopen(f"{base_url}/P04_Infographic_User_Manual.pdf", timeout=5) as info_pdf_resp:
            assert info_pdf_resp.status == 200
            info_pdf_head = info_pdf_resp.read(8)
            assert info_pdf_head.startswith(b"%PDF-"), "Served infographic PDF is not valid PDF"

        with urllib.request.urlopen(f"{base_url}/P04_Infographic_User_Manual.png", timeout=5) as png_resp:
            assert png_resp.status == 200
            png_head = png_resp.read(8)
            assert png_head.startswith(b"\x89PNG\r\n\x1a\n"), "Served infographic is not valid PNG"

        assert not console_errors, f"Console errors: {console_errors}"
        assert not failed_requests, f"Failed network requests: {failed_requests}"

        load_median = round(statistics.median(load_trials_ms), 1)
        filter_median = round(statistics.median(filter_trials_ms), 1)
        assert load_median <= 3000.0, f"A median > 3000ms: {load_median}"
        assert filter_median <= 1000.0, f"B median > 1000ms: {filter_median}"

        summary = {
            "browser": os.path.basename(browser_exe),
            "viewport_checked": ["1366x768", "1920x1080"],
            "console_errors": len(console_errors),
            "failed_requests": len(failed_requests),
            "overview_canvases_ok": True,
            "eda_canvases_ok": True,
            "slides_count": 15,
            "slide_canvases_ok": True,
            "dictionary_columns": 15,
            "criterion_A_load_ms": load_trials_ms,
            "criterion_A_median_ms": load_median,
            "criterion_A_pass": load_median <= 3000.0,
            "criterion_B_filter_ms": filter_trials_ms,
            "criterion_B_median_ms": filter_median,
            "criterion_B_pass": filter_median <= 1000.0,
            "in_app_benchmark": bm,
            "horizontal_overflow_1366": overflow_1366,
            "horizontal_overflow_1920": overflow_1920,
        }
        with open(RESULTS_JSON, "w", encoding="utf-8", newline="\n") as fp:
            json.dump(summary, fp, ensure_ascii=False, indent=2)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return summary
    finally:
        server.shutdown()
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    run_e2e()
