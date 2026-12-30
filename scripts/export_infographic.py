"""Generate standalone 1-page 16:9 Infographic User Manual PDF & 2x PNG via headless Chrome."""

from __future__ import annotations

import base64
import http.server
import json
import os
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_dashboard_e2e as v

OUT_PDF_REPORTS = r"C:\Ai-udon l\reports\P04_Infographic_User_Manual.pdf"
OUT_PDF_PUBLIC = r"C:\Ai-udon l\public\P04_Infographic_User_Manual.pdf"
OUT_PNG_REPORTS = r"C:\Ai-udon l\reports\P04_Infographic_User_Manual.png"
OUT_PNG_PUBLIC = r"C:\Ai-udon l\public\P04_Infographic_User_Manual.png"

INFOGRAPHIC_HTML = """<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>อินโฟกราฟิกคู่มือการใช้งานระบบ | รายการที่ 59 · CFPB P04</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@600;700&family=Noto+Sans+Thai:wght@400;500;600;700;800&family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: 13.333in 7.5in; margin: 0; }
    html, body {
      width: 1280px;
      height: 720px;
      overflow: hidden;
      background: #ffffff;
      font-family: "Noto Sans Thai", "Sarabun", "Segoe UI", system-ui, sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .mono { font-family: "JetBrains Mono", Consolas, monospace; }
    .poster {
      width: 1280px;
      height: 720px;
      padding: 16px 22px 12px;
      background: linear-gradient(180deg, #f6faff 0%, #ffffff 42%, #f9fcff 100%);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      overflow: hidden;
    }
    .hero-banner {
      background: linear-gradient(95deg, #1d4ed8 0%, #2563eb 52%, #059669 100%);
      border-radius: 16px;
      padding: 14px 20px;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .hero-left { display: flex; align-items: center; gap: 15px; }
    .badge-59 {
      width: 56px;
      height: 56px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.2);
      display: grid;
      place-items: center;
      font-size: 27px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .hero-eyebrow { font-size: 13.5px; font-weight: 700; color: #dbeafe; margin-bottom: 2px; }
    .hero-title { font-size: 23.5px; font-weight: 800; line-height: 1.22; letter-spacing: -0.015em; }
    .auth-pill {
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 999px;
      padding: 8px 18px;
      text-align: center;
      flex-shrink: 0;
    }
    .auth-pill-top { font-size: 12.5px; font-weight: 700; color: #ecfdf5; }
    .auth-pill-cred { font-size: 15px; font-weight: 800; color: #ffffff; margin-top: 1px; }

    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }
    .kpi-box {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-top-width: 4px;
      border-radius: 12px;
      padding: 9px 13px;
    }
    .kpi-box.blue { border-color: #bfdbfe; border-top-color: #2563eb; }
    .kpi-box.emerald { border-color: #a7f3d0; border-top-color: #059669; }
    .kpi-box.amber { border-color: #fde68a; border-top-color: #d97706; }
    .kpi-box.indigo { border-color: #c7d2fe; border-top-color: #4f46e5; }
    .kpi-title { font-size: 13px; font-weight: 700; color: #334155; }
    .kpi-num { font-size: 21px; font-weight: 800; margin: 2px 0; letter-spacing: -0.02em; }
    .kpi-box.blue .kpi-num { color: #0f172a; }
    .kpi-box.emerald .kpi-num { color: #059669; }
    .kpi-box.amber .kpi-num { color: #b45309; }
    .kpi-box.indigo .kpi-num { color: #3730a3; font-size: 17.5px; padding-top: 3px; }
    .kpi-sub { font-size: 12px; color: #475569; }

    .flow-heading {
      font-size: 17.5px;
      font-weight: 800;
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .flow-heading span { font-size: 12.5px; font-weight: 700; color: #1e40af; background: #eff6ff; border: 1px solid #bfdbfe; padding: 3px 10px; border-radius: 999px; }

    .steps-row {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 11px;
      flex: 1;
      min-height: 0;
    }
    .step-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 14px;
      padding: 12px 12px 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
    }
    .step-head { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
    .step-num {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      color: #ffffff;
      font-size: 15px;
      font-weight: 800;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .s-blue .step-num { background: #2563eb; }
    .s-blue .step-title { color: #1e3a8a; }
    .s-emerald .step-num { background: #059669; }
    .s-emerald .step-title { color: #065f46; }
    .s-indigo .step-num { background: #4f46e5; }
    .s-indigo .step-title { color: #312e81; }
    .step-title { font-size: 16px; font-weight: 800; line-height: 1.2; }
    .step-lead { font-size: 13px; font-weight: 700; color: #0f172a; margin-bottom: 5px; }
    .step-list { list-style: none; font-size: 12.6px; color: #334155; line-height: 1.48; display: flex; flex-direction: column; gap: 4px; }
    .step-tip {
      margin-top: 8px;
      border-radius: 8px;
      padding: 7px 8px;
      text-align: center;
      font-size: 11.8px;
      line-height: 1.35;
    }
    .s-blue .step-tip { background: #eff6ff; color: #1e3a8a; }
    .s-emerald .step-tip { background: #ecfdf5; color: #065f46; }
    .s-indigo .step-tip { background: #eef2ff; color: #312e81; }
    .step-tip strong { display: block; font-size: 12.2px; }

    .bottom-row {
      display: grid;
      grid-template-columns: 1.62fr 1fr;
      gap: 12px;
    }
    .info-box {
      border-radius: 13px;
      padding: 11px 15px;
      border: 1.5px solid #bfdbfe;
      background: #eff6ff;
    }
    .info-box.amber {
      border-color: #fde68a;
      background: #fffbeb;
    }
    .info-box h3 { font-size: 15px; font-weight: 800; color: #1e3a8a; margin-bottom: 5px; }
    .info-box.amber h3 { color: #92400e; }
    .info-list { list-style: none; font-size: 12.8px; color: #0f172a; line-height: 1.48; display: flex; flex-direction: column; gap: 3px; }
    .info-box.amber .info-list { color: #78350f; }
    .info-note { margin-top: 5px; font-size: 12.2px; font-weight: 700; color: #334155; }
    .info-box.amber .info-note { color: #92400e; }

    .footer-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: #475569;
      padding-top: 2px;
    }
    .footer-bar strong { color: #1e293b; }
  </style>
</head>
<body>
  <div class="poster">
    <header class="hero-banner">
      <div class="hero-left">
        <div class="badge-59">59</div>
        <div>
          <div class="hero-eyebrow">อินโฟกราฟิกคู่มือการใช้งานระบบ (INFOGRAPHIC USER MANUAL) · รายการที่ 59 ระดับ ปวช.</div>
          <div class="hero-title">คู่มือสำรวจข้อมูลร้องเรียน CFPB P04 (19,988,450 แถว · 0 Drift) ใน 5 ขั้นตอน</div>
        </div>
      </div>
      <div class="auth-pill">
        <div class="auth-pill-top">หน้า Login ทุกครั้ง (คลิกเดียวเข้าเว็บ)</div>
        <div class="auth-pill-cred mono">judge / skill59</div>
      </div>
    </header>

    <section class="kpi-strip">
      <div class="kpi-box blue">
        <div class="kpi-title">1. ข้อมูลครบถ้วนไม่ตัดแถวทิ้ง</div>
        <div class="kpi-num mono">19,988,450 แถว</div>
        <div class="kpi-sub">6.07 GB · 15 คอลัมน์ · ตกหล่น 0 แถว</div>
      </div>
      <div class="kpi-box emerald">
        <div class="kpi-title">2. ตรวจซ้ำ 2 รอบตรงกัน 100%</div>
        <div class="kpi-num mono">0 Drift · ID ไม่ซ้ำ</div>
        <div class="kpi-sub">คง Tags 95.73% และติดธง -1 วัน (7,050 แถว)</div>
      </div>
      <div class="kpi-box amber">
        <div class="kpi-title">3. สถาปัตยกรรม Cube ความเร็วสูง</div>
        <div class="kpi-num mono">6.07 GB → 640 KB</div>
        <div class="kpi-sub">โหลด ~0.5 วิ (≤3s) · กรอง ~0.07 วิ (≤1s)</div>
      </div>
      <div class="kpi-box indigo">
        <div class="kpi-title">4. ใช้ได้ทั้งออนไลน์ &amp; ออฟไลน์</div>
        <div class="kpi-num mono">Vercel + run_local.bat</div>
        <div class="kpi-sub">เก็บ ECharts ในเครื่อง ทำงานครบแม้ไร้เน็ต</div>
      </div>
    </section>

    <div class="flow-heading">
      <div>เส้นทางการใช้งานมาตรฐาน 5 ขั้นตอนบนเว็บแดชบอร์ด</div>
      <span>เข้าสู่ระบบ → กรอง ≤ 3 คลิก → สถิติ EDA → ค้นหา &amp; ส่งออก → ทดสอบระบบ</span>
    </div>

    <section class="steps-row">
      <article class="step-card s-blue">
        <div>
          <div class="step-head"><div class="step-num">1</div><div class="step-title">เข้าสู่ระบบ (1 คลิก)</div></div>
          <div class="step-lead">บังคับ Login ทุกครั้งที่เปิด/รีเฟรช:</div>
          <ul class="step-list">
            <li>• โหลด Cube 19.99M รอไว้เบื้องหลังทันที</li>
            <li>• กรอกค่าตั้งต้น <code class="mono">judge / skill59</code> ไว้แล้ว</li>
            <li>• กดเลือก <code class="mono">analyst / skill59</code> ได้ใน 1 คลิก</li>
          </ul>
        </div>
        <div class="step-tip"><strong>ปลอดภัย &amp; พร้อมใช้งานทันที</strong>มีปุ่ม "สลับบัญชี" และ "ออกจากระบบ" บนมุมขวาบน</div>
      </article>

      <article class="step-card s-blue">
        <div>
          <div class="step-head"><div class="step-num">2</div><div class="step-title">ภาพรวม &amp; กรองไว</div></div>
          <div class="step-lead">ดู KPI หลักและกรองใน ≤ 3 คลิก:</div>
          <ul class="step-list">
            <li>• ยอดรวม 19.99M | ทันเวลา 99.41%</li>
            <li>• กดปุ่ม "เลือกดูใน 1 คลิก" บนแถบกรอง</li>
            <li>• คลิกจุดหรือแท่งบนกราฟเพื่อกรองสด</li>
          </ul>
        </div>
        <div class="step-tip"><strong>อัปเดตทั้งเว็บใน ~0.07 วินาที</strong>อ่านกล่อง "พบอะไร–บอกอะไร–ทำต่อ" ใต้กราฟทุกใบ</div>
      </article>

      <article class="step-card s-emerald">
        <div>
          <div class="step-head"><div class="step-num">3</div><div class="step-title">เจาะสถิติ (แท็บ 2)</div></div>
          <div class="step-lead">หลักฐานสถิติครบเกณฑ์ 3.5.2:</div>
          <ul class="step-list">
            <li>• Histogram + Boxplot 2 ตัวแปรหลัก</li>
            <li>• เทียบ 8 สินค้า (Debt Collection 96.48%)</li>
            <li>• Heatmap 7×7 &amp; Scatter Top 80 บริษัท</li>
          </ul>
        </div>
        <div class="step-tip"><strong>สลับสเกล Log10 / ปกติ ได้อิสระ</strong>แจ้งเตือนชัดเจน: สหสัมพันธ์ไม่ใช่เหตุ–ผล</div>
      </article>

      <article class="step-card s-emerald">
        <div>
          <div class="step-head"><div class="step-num">4</div><div class="step-title">ค้นหา &amp; โหลด CSV</div></div>
          <div class="step-lead">แท็บ 3 เจาะลึก &amp; แท็บ 4 คุณภาพ:</div>
          <ul class="step-list">
            <li>• ค้นหา เรียงลำดับ สินค้า/บริษัท/รัฐ</li>
            <li>• เปิดดูข้อมูลตัวอย่างจริง 1,000 แถว</li>
            <li>• เช็กตารางกระทบยอด 0 Drift + 15 คอลัมน์</li>
          </ul>
        </div>
        <div class="step-tip"><strong>ส่งออกไฟล์ CSV (UTF-8 BOM)</strong>เปิดใน Excel ภาษาไทยสมบูรณ์ไม่เพี้ยน</div>
      </article>

      <article class="step-card s-indigo">
        <div>
          <div class="step-head"><div class="step-num">5</div><div class="step-title">ทดสอบระบบ (แท็บ 5)</div></div>
          <div class="step-lead">ตรวจวัดความเร็วและสถานะฉุกเฉิน:</div>
          <ul class="step-list">
            <li>• กด "ทดสอบความเร็ว 3 รอบ" วัด A / B</li>
            <li>• ทดลองสถานะ Loading / Empty / Error</li>
            <li>• นำทางด้วย Breadcrumb + ปุ่มย้อนกลับ</li>
          </ul>
        </div>
        <div class="step-tip"><strong>เข้าสื่อนำเสนอแยกผ่านทางตรง</strong>เปิดสไลด์ที่ <code class="mono">/slides</code> หรือ PDF 15 หน้า</div>
      </article>
    </section>

    <section class="bottom-row">
      <div class="info-box">
        <h3>สรุปวิธีอ่านตัวเลขให้เข้าใจตรงกัน &amp; ข้อจำกัดข้อมูล (ไม่สรุปเกินหลักฐาน)</h3>
        <ul class="info-list">
          <li>• <strong>ใช้ค่ากลาง (Median = 0 วัน) และ P95 (1 วัน) แทนค่าเฉลี่ยเดี่ยว:</strong> เพราะ 94.22% ส่งต่อทันทีในวันเดียวกัน</li>
          <li>• <strong>ต้องแยกดูอัตราตอบทันเวลาตามกลุ่ม (Stratified SLA):</strong> กลุ่มทวงถามหนี้ได้ 96.48% ขณะที่กลุ่มเครดิตสูงถึง 99.90%</li>
          <li>• <strong>ข้อจำกัดสำคัญ:</strong> ไม่มีข้อความบรรยายคำร้อง (Narrative), คอลัมน์ Tags ว่าง 95.73% และเดือน 2026-12 ตัดยอดถึงวันที่ 19 ธ.ค. 2026</li>
        </ul>
        <div class="info-note">คำย่อ: ค่ากลาง (Median) = ตัวตรงกลางไม่โดนเลขสูงดึง · P95 = 95% ไม่เกินค่านี้ · 0 Drift = ยอดตรงต้นฉบับ 100%</div>
      </div>

      <div class="info-box amber">
        <h3>ช่องทางเข้าใช้งาน (ออนไลน์ &amp; สำรองออฟไลน์)</h3>
        <ul class="info-list">
          <li><strong>1. ออนไลน์หลัก:</strong> <span class="mono">https://ai-udon-l.vercel.app/</span></li>
          <li><strong>2. ออฟไลน์ในเครื่อง:</strong> ดับเบิลคลิก <code class="mono">run_local.bat</code></li>
          <li><strong>3. URL ในเครื่อง:</strong> <span class="mono">http://127.0.0.1:8080</span> (ครบ 100%)</li>
          <li><strong>4. เอกสาร PDF นี้:</strong> <span class="mono">/P04_Infographic_User_Manual.pdf</span></li>
        </ul>
        <div class="info-note">บัญชีทดสอบ: <span class="mono">judge / skill59</span> และ <span class="mono">analyst / skill59</span></div>
      </div>
    </section>

    <footer class="footer-bar">
      <div><strong>ที่มาข้อมูล:</strong> CFPB Consumer Complaint Database (P04.csv) · ช่วงข้อมูล 2011-12-01 ถึง 2026-12-19 · เวอร์ชัน v1.0-cleaned · 0 Drift</div>
      <div><strong>โครงการ AI-Udon-l · รายการที่ 59 ระดับ ปวช.</strong></div>
    </footer>
  </div>
  <script>window.__infographicReady = true;</script>
</body>
</html>
"""


class PosterHandler(v.QuietHandler):
    """Serve standalone Infographic HTML cleanly at /_infographic_poster.html."""

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] == "/_infographic_poster.html":
            body = INFOGRAPHIC_HTML.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def count_pdf_pages(raw: bytes) -> int:
    text = raw.decode("latin1", errors="ignore")
    return len(re.findall(r"/Type\s*/Page\b(?!s)", text))


def export_infographic() -> dict:
    browser_exe = v.find_browser()
    http_port = v.free_port()
    cdp_port = v.free_port()
    handler = lambda *args, **kwargs: PosterHandler(*args, directory=v.PUBLIC_DIR, **kwargs)
    server = v.ThreadingServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    user_data_dir = tempfile.mkdtemp(prefix="ai_udon_info_pdf_")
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
            cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{http_port}/_infographic_poster.html"})
            v.wait_until(cdp, "window.__infographicReady === true", timeout=15.0)
            cdp.eval_js("document.fonts ? document.fonts.ready : true")
            time.sleep(0.35)

            # 1. Capture high-DPI 2x PNG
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

            # 2. Export crisp single-page 16:9 widescreen PDF
            cdp.call("Emulation.setEmulatedMedia", {"media": "print"})
            time.sleep(0.2)
            pdf_res = cdp.call("Page.printToPDF", {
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
            pdf_bytes = base64.b64decode(pdf_res["data"])
            assert pdf_bytes.startswith(b"%PDF-"), "Invalid PDF header"
            pages = count_pdf_pages(pdf_bytes)
            assert pages == 1, f"Expected 1 PDF page, got {pages}"
            for dest in (OUT_PDF_REPORTS, OUT_PDF_PUBLIC):
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, "wb") as fp:
                    fp.write(pdf_bytes)

            return {
                "pdf_reports": OUT_PDF_REPORTS,
                "pdf_public": OUT_PDF_PUBLIC,
                "pdf_bytes": len(pdf_bytes),
                "pdf_pages": pages,
                "png_reports": OUT_PNG_REPORTS,
                "png_public": OUT_PNG_PUBLIC,
                "png_bytes": len(png_bytes),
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
