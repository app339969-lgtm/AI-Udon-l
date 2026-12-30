"""Render 5 high-DPI ECharts PNGs for Canva slides and upload raw bytes to Canva upload URLs."""

from __future__ import annotations

import argparse
import base64
import functools
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_dashboard_e2e as v

DEFAULT_OUT_DIR = r"C:\Users\Lenovo\.gemini\antigravity\brain\9d694b06-ab6b-492a-96be-31a28666a9c4\scratch\charts"
BENCHMARK_JSON = r"C:\Ai-udon l\reports\p04_e2e_benchmark.json"

CHART_HTML = r"""<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1120px;
    height: 640px;
    overflow: hidden;
    background: #ffffff;
    font-family: "Noto Sans Thai", "Sarabun", "Segoe UI", Tahoma, sans-serif;
    color: #0f172a;
    padding: 20px 24px 16px;
    display: flex;
    flex-direction: column;
  }
  .hdr {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 6px;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 8px;
  }
  .title { font-size: 21px; font-weight: 800; color: #0f172a; }
  .sub { font-size: 13px; color: #475569; font-weight: 600; }
  #chart { flex: 1; width: 100%; }
  .foot { font-size: 12px; color: #64748b; padding-top: 4px; text-align: right; }
</style>
<script src="/vendor/echarts.min.js"></script>
</head>
<body>
  <div class="hdr">
    <div class="title" id="cTitle"></div>
    <div class="sub" id="cSub"></div>
  </div>
  <div id="chart"></div>
  <div class="foot" id="cFoot"></div>
<script>
const ALIAS = {
  'Credit reporting or other personal consumer reports': 'Credit Reporting (หลัก)',
  'Credit reporting, credit repair services, or other personal consumer reports': 'Credit Reporting & Repair',
  'Money transfer, virtual currency, or money service': 'Money Transfer / Virtual',
  'Checking or savings account': 'Checking / Savings',
  'Credit card or prepaid card': 'Credit / Prepaid Card',
};
const alias = s => ALIAS[s] || s;
let cubeData = null;
let chartInst = null;

async function initCube() {
  const r = await fetch('/data/p04_cubes.json');
  cubeData = await r.json();
  chartInst = echarts.init(document.getElementById('chart'), null, { renderer: 'canvas' });
  window.__exporterReady = true;
}

function renderKind(kind, perfA, perfB) {
  const d = cubeData;
  const years = d.dictionaries.years;
  const yearTotals = years.map((_, yi) => d.core_cube.filter(r => r[0] === yi).reduce((s, r) => s + r[4], 0));
  const prods = d.dictionaries.products.slice(0, 6).map((name, idx) => ({
    name: alias(name),
    n: d.core_cube.filter(r => r[1] === idx).reduce((s, r) => s + r[4], 0),
    yes: d.core_cube.filter(r => r[1] === idx && r[3] === 0).reduce((s, r) => s + r[4], 0),
  }));
  const revP = [...prods].reverse();

  const titleEl = document.getElementById('cTitle');
  const subEl = document.getElementById('cSub');
  const footEl = document.getElementById('cFoot');
  chartInst.clear();

  if (kind === 'trend') {
    titleEl.textContent = 'แนวโน้มจำนวนข้อร้องเรียนรายปี (2011–2026*)';
    subEl.textContent = 'หน่วย: เรื่อง/ปี · แกนเริ่มที่ 0';
    footEl.textContent = 'ที่มา: CFPB P04 (n = 19,988,450 แถว) · *ปี 2026 นับถึง 2026-12-19';
    chartInst.setOption({
      animation: false,
      grid: { left: 68, right: 32, top: 36, bottom: 44 },
      xAxis: { type: 'category', data: years.map(String), axisLabel: { color: '#334155', fontSize: 13, fontWeight: 600 } },
      yAxis: {
        type: 'value', min: 0,
        axisLabel: { color: '#475569', fontSize: 13, formatter: val => val >= 1e6 ? (val/1e6).toFixed(1)+'M' : val === 0 ? '0' : (val/1e3).toFixed(0)+'K' },
        splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } }
      },
      series: [{
        type: 'line', smooth: 0.22, symbolSize: 9,
        lineStyle: { width: 4, color: '#2563eb' },
        itemStyle: { color: '#2563eb', borderColor: '#ffffff', borderWidth: 2 },
        label: {
          show: true, position: 'top', distance: 8, color: '#1e3a8a', fontSize: 12.5, fontWeight: 800,
          textBorderColor: '#ffffff', textBorderWidth: 3,
          formatter: p => {
            const yr = years[p.dataIndex];
            if ([2020, 2024, 2025, 2026].includes(yr)) {
              return p.value >= 1e6 ? (p.value/1e6).toFixed(2)+'M' : (p.value/1e3).toFixed(0)+'K';
            }
            return '';
          }
        },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(37,99,235,0.32)' },
            { offset: 1, color: 'rgba(37,99,235,0.03)' }
          ])
        },
        data: yearTotals
      }]
    });
  } else if (kind === 'products') {
    titleEl.textContent = 'Top 6 ผลิตภัณฑ์ทางการเงินที่ถูกร้องเรียนสูงสุด';
    subEl.textContent = 'หน่วย: เรื่อง · แกนเริ่มที่ 0';
    footEl.textContent = 'ที่มา: CFPB P04 (n = 19,988,450 แถว) · รวม Credit Reporting หลัก 71.28%';
    chartInst.setOption({
      animation: false,
      grid: { left: 220, right: 86, top: 20, bottom: 42 },
      xAxis: {
        type: 'value', min: 0, max: 16e6, interval: 4e6,
        axisLabel: { color: '#475569', fontSize: 13, formatter: val => val >= 1e6 ? (val/1e6).toFixed(0)+'M' : val === 0 ? '0' : (val/1e3).toFixed(0)+'K' },
        splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } }
      },
      yAxis: { type: 'category', data: revP.map(p => p.name), axisLabel: { color: '#0f172a', fontSize: 14, fontWeight: 600 } },
      series: [{
        type: 'bar', barWidth: 38, showBackground: true,
        backgroundStyle: { color: '#f1f5f9', borderRadius: [0, 8, 8, 0] },
        label: { show: true, position: 'right', color: '#0f172a', fontSize: 13.5, fontWeight: 700,
          formatter: p => p.value >= 1e6 ? (p.value/1e6).toFixed(2)+'M' : (p.value/1e3).toFixed(0)+'K' },
        data: revP.map((p, i) => ({
          value: p.n,
          itemStyle: {
            color: i === revP.length - 1
              ? new echarts.graphic.LinearGradient(0, 0, 1, 0, [{ offset: 0, color: '#2563eb' }, { offset: 1, color: '#4f46e5' }])
              : '#60a5fa',
            borderRadius: [0, 8, 8, 0]
          }
        }))
      }]
    });
  } else if (kind === 'strat') {
    titleEl.textContent = 'อัตราตอบกลับทันเวลาแยกตามกลุ่มผลิตภัณฑ์ (Stratified SLA)';
    subEl.textContent = 'แจ้งชัด: แกนตั้งเริ่ม 90%–100% เพื่อเทียบความต่างรายกลุ่ม';
    footEl.textContent = 'ที่มา: CFPB P04 · เฉลี่ยรวม 99.41% แต่ Debt Collection (n=1.27M) อยู่ที่ 96.48%';
    chartInst.setOption({
      animation: false,
      grid: { left: 66, right: 24, top: 36, bottom: 72 },
      xAxis: { type: 'category', data: prods.map(p => p.name), axisLabel: { color: '#0f172a', fontSize: 12.5, fontWeight: 600, rotate: 14 } },
      yAxis: { type: 'value', min: 90, max: 100, axisLabel: { color: '#475569', fontSize: 13, formatter: '{value}%' }, splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } } },
      series: [{
        type: 'bar', barWidth: 58,
        label: { show: true, position: 'top', color: '#0f172a', fontSize: 13.5, fontWeight: 700, formatter: '{c}%' },
        data: prods.map(p => {
          const pct = Number((p.yes / p.n * 100).toFixed(2));
          return {
            value: pct,
            itemStyle: { color: pct >= 99 ? '#059669' : pct >= 98 ? '#2563eb' : '#d97706', borderRadius: [8, 8, 0, 0] }
          };
        })
      }]
    });
  } else if (kind === 'hist') {
    const bins = new Array(14).fill(0);
    d.core_cube.forEach(r => { for (let b = 0; b < 14; b++) bins[b] += r[13 + b]; });
    titleEl.textContent = 'การกระจายระยะเวลาส่งต่อเรื่อง (processing_days) — Log10 Scale';
    subEl.textContent = 'แจ้งชัด: แกนตั้ง Log10(จำนวนแถว) เพื่อแสดงหางยาวครบทุกแถว';
    footEl.textContent = 'ค่าติดลบ (<0 วัน) 7,050 แถว · ส่งต่อวันเดียวกัน 94.22% · >30 วัน 99,798 แถว (Max 1,962 วัน)';
    chartInst.setOption({
      animation: false,
      grid: { left: 74, right: 24, top: 38, bottom: 72 },
      xAxis: { type: 'category', data: d.dictionaries.hist_bins, axisLabel: { rotate: 24, color: '#0f172a', fontSize: 12, fontWeight: 600 } },
      yAxis: { type: 'value', name: 'log10(แถว)', nameTextStyle: { color: '#475569', fontSize: 12 }, axisLabel: { color: '#475569', fontSize: 12.5, formatter: val => '10^'+val }, splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } } },
      series: [{
        type: 'bar',
        label: {
          show: true, position: 'top', color: '#334155', fontSize: 11, fontWeight: 700,
          formatter: p => {
            const raw = bins[p.dataIndex];
            if (raw >= 1e6) return (raw/1e6).toFixed(2)+'M';
            if (raw >= 1e4) return (raw/1e3).toFixed(1)+'K';
            return raw.toLocaleString();
          }
        },
        data: bins.map((val, i) => ({
          value: val > 0 ? Number(Math.log10(val).toFixed(2)) : 0,
          itemStyle: { color: i === 0 ? '#d97706' : i >= 11 ? '#dc2626' : '#2563eb', borderRadius: [6, 6, 0, 0] }
        }))
      }]
    });
  } else if (kind === 'perf') {
    titleEl.textContent = 'ผลทดสอบความเร็วบน Google Chrome จริง (3-Trial Median)';
    subEl.textContent = 'เปรียบเทียบเวลาวัดจริงกับเกณฑ์การแข่งขัน 3.5.6 (ms)';
    footEl.textContent = 'อ้างอิง: reports/p04_e2e_benchmark.json (cacheDisabled: true, 19.99M Cube 640 KB)';
    chartInst.setOption({
      animation: false,
      grid: { left: 195, right: 92, top: 28, bottom: 44 },
      xAxis: { type: 'value', name: 'ms', axisLabel: { color: '#475569', fontSize: 13 }, splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } } },
      yAxis: {
        type: 'category',
        data: ['เกณฑ์ B (กำหนด ≤ 1s)', 'วัดจริง B (ตอบสนองตัวกรอง)', 'เกณฑ์ A (กำหนด ≤ 3s)', 'วัดจริง A (โหลดหน้าแรก)'],
        axisLabel: { color: '#0f172a', fontSize: 13.5, fontWeight: 700 }
      },
      series: [{
        type: 'bar', barWidth: 42,
        label: { show: true, position: 'right', formatter: '{c} ms', color: '#0f172a', fontSize: 14, fontWeight: 800 },
        data: [
          { value: 1000, itemStyle: { color: '#cbd5e1', borderRadius: [0, 8, 8, 0] } },
          { value: perfB, itemStyle: { color: '#059669', borderRadius: [0, 8, 8, 0] } },
          { value: 3000, itemStyle: { color: '#cbd5e1', borderRadius: [0, 8, 8, 0] } },
          { value: perfA, itemStyle: { color: '#2563eb', borderRadius: [0, 8, 8, 0] } },
        ]
      }]
    });
  }
}

initCube();
</script>
</body>
</html>
"""

CHARTS = [
    ("trend", "01_yearly_trend.png"),
    ("products", "02_top_products.png"),
    ("strat", "03_stratified_sla.png"),
    ("hist", "04_pdays_log10_hist.png"),
    ("perf", "05_chrome_perf.png"),
]


class ChartHandler(v.QuietHandler):
    def do_GET(self):  # noqa: N802
        if self.path == "/__chart_export.html":
            raw = CHART_HTML.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        super().do_GET()


def render_charts(out_dir: str) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    with open(BENCHMARK_JSON, "r", encoding="utf-8") as fp:
        bm = json.load(fp)
    perf_a = float(bm["criterion_A_median_ms"])
    perf_b = float(bm["criterion_B_median_ms"])

    browser_exe = v.find_browser()
    http_port = v.free_port()
    cdp_port = v.free_port()
    handler = functools.partial(ChartHandler, directory=v.PUBLIC_DIR)
    server = v.ThreadingServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    user_data_dir = tempfile.mkdtemp(prefix="ai_udon_canva_charts_")
    proc = subprocess.Popen(
        [
            browser_exe,
            "--headless=new",
            "--disable-gpu",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1120,640",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    saved_paths: list[str] = []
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
                "width": 1120, "height": 640, "deviceScaleFactor": 2, "mobile": False
            })
            cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{http_port}/__chart_export.html"})
            v.wait_until(cdp, "window.__exporterReady === true", timeout=15.0)
            for kind, fname in CHARTS:
                cdp.eval_js(f"renderKind({json.dumps(kind)}, {perf_a}, {perf_b})")
                time.sleep(0.15)
                shot = cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True})
                out_path = os.path.join(out_dir, fname)
                with open(out_path, "wb") as fp:
                    fp.write(base64.b64decode(shot["data"]))
                saved_paths.append(out_path)
        finally:
            cdp.close()
    finally:
        server.shutdown()
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()
    return saved_paths


def upload_to_canva(mapping_path: str) -> dict:
    with open(mapping_path, "r", encoding="utf-8") as fp:
        items = json.load(fp)
    results = {}
    for item in items:
        fpath = item["file"]
        url = item["upload_url"]
        with open(fpath, "rb") as fp:
            raw = fp.read()
        req = urllib.request.Request(
            url,
            data=raw,
            method="POST",
            headers={
                "Content-Type": "application/octet-stream",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Upload failed HTTP {e.code} for {fpath}: {err_body[:500]}") from e
        results[os.path.basename(fpath)] = body
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Render & upload ECharts assets for Canva.")
    parser.add_argument("--out-dir", default=DEFAULT_OUT_DIR)
    parser.add_argument("--upload-json", help="JSON list of {file, upload_url} entries to POST raw PNG bytes.")
    args = parser.parse_args()

    if args.upload_json:
        out = upload_to_canva(args.upload_json)
        print(json.dumps(out, ensure_ascii=False, indent=2))
    else:
        paths = render_charts(args.out_dir)
        print(json.dumps({"rendered": paths}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
