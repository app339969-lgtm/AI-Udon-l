# AI-Udon-l — P04 CFPB Consumer Complaints (Lossless Cleaning, Dashboard & Day 2 Deck)

โปรเจกต์วิเคราะห์ข้อมูลขนาดใหญ่ระดับ ปวช. (รายการที่ 59 เกณฑ์ปรับปรุง 2568–2572) สำหรับชุดข้อมูล **P04: CFPB Consumer Complaint Database** ครบถ้วน **19,988,450 แถว × 15 คอลัมน์** (`6.07 GB`) แบบ Lossless 100% พร้อมเว็บแดชบอร์ดตอบสนองระดับมิลลิวินาที สไลด์นำเสนอโต้ตอบ และหลักฐานตรวจสอบครบทุกข้อย่อย (`3.5.1–3.5.8`)

## โครงสร้างไฟล์

```text
C:\Ai-udon l\
├── P04.csv                              # ต้นฉบับ (6.07 GB, gitignored)
├── data_cleaned\
│   ├── P04.csv                          # ไฟล์หลังคลีน UTF-8, LF (6.07 GB, gitignored)
│   └── P04_sample.csv                   # ตัวอย่าง 1,000 แถวสำหรับตรวจเร็ว (tracked)
├── public\                              # เว็บแดชบอร์ด & สไลด์พร้อม Deploy (Vercel / Local)
│   ├── index.html                       # แดชบอร์ดหลัก 5 แท็บ (Daylight Executive Pro)
│   ├── slides.html                      # สไลด์นำเสนอ Day 2 (16:9 Stage: 10 สไลด์ + 5 Q&A)
│   ├── P04_Presentation_16x9.pdf        # ไฟล์สไลด์ PDF 16:9 (15 หน้า) ดาวน์โหลดได้จากหน้าเว็บ
│   ├── P04_Infographic_User_Manual.png  # เอกสารอินโฟกราฟิกคู่มือใช้งาน (3.2.1.5(2)) ดาวน์โหลดได้จากเว็บ
│   ├── css\styles.css                   # High-Contrast UI & Print PDF Stylesheet
│   ├── js\app.js                        # Client Cube Filtering & Benchmark Engine
│   ├── vendor\echarts.min.js            # Apache ECharts 5.6.0 (ทำงานออฟไลน์ 100%)
│   └── data\
│       ├── p04_cubes.json               # Pre-aggregated Cubes จาก 19.99M แถว (640 KB, 0 Drift)
│       └── P04_sample.csv               # สำเนาตัวอย่างสำหรับดาวน์โหลดจากหน้าเว็บ
├── scripts\
│   ├── clean_and_verify_p04.py          # คลีนแบบ Streaming + ตรวจซ้ำอิสระ 2 รอบ
│   ├── build_p04_cubes.py               # สร้าง Cubes จาก 19.99M แถว + Assert 0 Drift
│   ├── export_slides_pdf.py             # ส่งออกสไลด์เป็นไฟล์ PDF 16:9 (15 หน้า) ด้วย Chrome
│   ├── export_infographic.py            # ส่งออกอินโฟกราฟิกคู่มือใช้งานเป็นภาพ PNG ความละเอียดสูง
│   ├── export_canva_assets.py           # เรนเดอร์ PNG กราฟความละเอียดสูงสำหรับนำเข้า Canva
│   ├── verify_dashboard_e2e.py          # ทดสอบ Chrome E2E + วัดความเร็ว 3 รอบ (A/B)
│   └── requirements.txt                 # ใช้ Python Standard Library (>= 3.10) เท่านั้น
├── reports\
│   ├── p04_cleaning_audit.json          # ผลตรวจคลีนและ Reconciliation (JSON)
│   ├── p04_e2e_benchmark.json           # ผลทดสอบความเร็ว Chrome จริง 3 รอบ (JSON)
│   ├── P04_DATA_CLEANING_REPORT.md      # รายงาน Before–After, Outliers, Missing Patterns
│   ├── P04_DATA_DICTIONARY.md           # พจนานุกรมข้อมูลครบทั้ง 15 คอลัมน์
│   ├── P04_EDA_SUMMARY.md               # สรุปสถิติสำรวจ สหสัมพันธ์ และ Insights
│   ├── P04_PERFORMANCE_EVIDENCE.md      # หลักฐานสถาปัตยกรรมความเร็ว (3.5.6)
│   ├── P04_QUICK_GUIDE.md               # คู่มือ 1 หน้าสำหรับคณะกรรมการ (3.5.5)
│   ├── P04_PRESENTATION_AND_QA.md       # แผนสไลด์ บทพูด และโพย Q&A (3.5.7–3.5.8)
│   ├── P04_Presentation_16x9.pdf        # ไฟล์สไลด์นำเสนอ 15 หน้า ขนาด 16:9
│   ├── P04_Infographic_User_Manual.pdf  # อินโฟกราฟิกคู่มือการใช้งานฉบับสมบูรณ์ (PDF 1 หน้า 16:9 แยกต่างหาก)
│   └── P04_Infographic_User_Manual.png  # ภาพอินโฟกราฟิกคู่มือการใช้งานความละเอียดสูง (PNG 2x DPI)
├── vercel.json                          # ตั้งค่า Deploy Static Directory = public
├── run_local.bat / run_local.ps1        # ระบบสำรองออฟไลน์ (http://127.0.0.1:8080)
└── .gitignore                           # กันไฟล์ >100 MB (P04.csv & data_cleaned/P04.csv)
```

## การเปิดใช้งานเว็บแดชบอร์ด

- **แบบออฟไลน์ / ในเครื่อง (Offline Fallback):** ดับเบิลคลิก [`run_local.bat`](./run_local.bat) หรือรัน [`run_local.ps1`](./run_local.ps1) แล้วเปิด `http://127.0.0.1:8080`
- **แบบออนไลน์:** Deploy โฟลเดอร์ `public` ผ่าน Vercel (`vercel.json` ตั้งค่าไว้พร้อมแล้ว)
- **บัญชีทดสอบ (แสดงหน้า Login ทุกครั้งที่เปิดหรือรีเฟรชหน้าแรก):** `judge / skill59` (ค่าตั้งต้นคลิกเดียว) หรือ `analyst / skill59` (พร้อมปุ่ม **สลับบัญชี** และ **ออกจากระบบ** มุมขวาบน)
- **ไฟล์คู่มือและสไลด์แยกต่างหาก (นำปุ่มออกจากหน้าแอปแล้ว):** เปิดคู่มืออินโฟกราฟิก 1 หน้าได้ที่ `/P04_Infographic_User_Manual.pdf` ([reports/P04_Infographic_User_Manual.pdf](./reports/P04_Infographic_User_Manual.pdf)) และสไลด์นำเสนอได้ที่ `/slides` หรือ `/P04_Presentation_16x9.pdf`

## คำสั่งรันซ้ำครบทุกขั้นตอน (Reproducibility)

```powershell
# 1. คลีนไฟล์ 6.07 GB และตรวจซ้ำอิสระ 2 รอบ
python "C:\Ai-udon l\scripts\clean_and_verify_p04.py"

# 2. สร้าง Pre-aggregated Cubes จากทั้ง 19,988,450 แถว
python "C:\Ai-udon l\scripts\build_p04_cubes.py"

# 3. ทดสอบ E2E และวัดความเร็ว 3 รอบบน Chrome จริง
python "C:\Ai-udon l\scripts\verify_dashboard_e2e.py"

# 4. ส่งออกสไลด์ 15 หน้าเป็นไฟล์ PDF 16:9
python "C:\Ai-udon l\scripts\export_slides_pdf.py"
```

## ผลทดสอบความเร็วที่วัดได้จริง (Google Chrome, Cold Cache)
- อ้างอิงผลล่าสุดใน [`reports/p04_e2e_benchmark.json`](./reports/p04_e2e_benchmark.json) และ [`reports/P04_PERFORMANCE_EVIDENCE.md`](./reports/P04_PERFORMANCE_EVIDENCE.md):
- **เกณฑ์ A (เปิดหน้าแรกจน KPI & กราฟพร้อม):** มัธยฐาน **`355.4`–`434.8 ms`** (`≤ 3,000 ms` **PASS**)
- **เกณฑ์ B (เปลี่ยนตัวกรอง / รีเซ็ต):** มัธยฐาน **`54.6`–`62.6 ms`** (`≤ 1,000 ms` **PASS**)
- **ความถูกต้อง:** `console_errors = 0`, `failed_requests = 0`, Reconciliation Drift = `0`
