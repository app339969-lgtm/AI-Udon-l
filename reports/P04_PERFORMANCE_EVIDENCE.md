# รายงานหลักฐานประสิทธิภาพและสถาปัตยกรรมความเร็ว (Performance Evidence) — เกณฑ์ 3.5.6

> **วัตถุประสงค์:** แสดงหลักฐานวิธีรองรับความเร็วที่ตรวจสอบได้จริงและผลทดสอบมาตรฐาน 3 รอบบนเบราว์เซอร์จริง (Google Chrome) เพื่อให้ผ่านเกณฑ์ `3.5.6` เต็ม **5 / 5 คะแนน**

---

## 1. สถาปัตยกรรมรองรับความเร็ว (Optimization Architecture)

ไฟล์ต้นทางหลังคลีน (`data_cleaned/P04.csv`) มีขนาดใหญ่ถึง **6.07 GB (19,988,450 แถว)** หากให้เบราว์เซอร์โหลดหรือสแกนไฟล์ CSV โดยตรงจะใช้เวลานานเกินเพดานและทำให้หน่วยความจำเต็ม ทีมจึงออกแบบระบบ 3 ชั้นดังนี้:

1. **Pre-Aggregated Exact Cubes (Offline Streaming Pipeline):**
   - สคริปต์ [`scripts/build_p04_cubes.py`](../scripts/build_p04_cubes.py) อ่านข้อมูลทั้ง `19,988,450` แถวแบบ Streaming (ใช้ RAM < 200 MB, ใช้เวลาสร้าง 141.78 วินาที) แล้วยุบรวมเป็น Exact Cubes ขนาดกะทัดรัดเพียง **`640,393` bytes (`640 KB`)** ใน [`public/data/p04_cubes.json`](../public/data/p04_cubes.json)
   - เก็บสถิติครบทั้ง `n`, `sum`, `sum_of_squares`, `min`, `max`, `neg_cnt`, `gt30_cnt`, `z_out_cnt`, และ `14` Histogram Bin Counts โดยยืนยันส่วนต่าง `0 Drift` กับ [`p04_cleaning_audit.json`](./p04_cleaning_audit.json)
2. **Local Vendored Visualization Engine & Parallel Preload Login Gate:**
   - เก็บ Apache ECharts 5 (`1.03 MB`) ไว้ในเครื่องที่ `public/vendor/echarts.min.js` ลดความหน่วง DNS/TLS ภายนอกและรองรับการใช้งานออฟไลน์ 100%
   - แสดงหน้าจอเข้าสู่ระบบ (Mandatory Login Gate) ทันทีตั้งแต่โหลด/รีเฟรชหน้าแรก พร้อมโหลดและคำนวณ Cube รอไว้เบื้องหลัง ทำให้กดเข้าสู่ระบบด้วย `judge / skill59` แล้วเปิดภาพรวมได้ทันทีใน `< 20 ms` โดยยังคงเวลาโหลด `A ≤ 3,000 ms`
3. **In-Memory Typed Loop & Batch Render:**
   - ตัวกรองทุกตัวคำนวณบน Array ขนาดกะทัดรัด (1,454 แถวใน `core_cube`) ในหน่วยความจำหลักของเบราว์เซอร์ภายในไม่กี่มิลลิวินาที แล้วอัปเดต KPI และกราฟพร้อมกันในรอบเดียว

---

## 2. ผลการทดสอบความเร็ว 3 รอบจริง (Automated Chrome CDP Verification)

ทดสอบด้วยสคริปต์ [`scripts/verify_dashboard_e2e.py`](../scripts/verify_dashboard_e2e.py) ผ่าน **Google Chrome (`chrome.exe`)** บน Local Server (`127.0.0.1`) ภายใต้เงื่อนไข **Cold Cache (`Network.setCacheDisabled = true`)**:

| เกณฑ์การทดสอบ | รอบที่ 1 | รอบที่ 2 | รอบที่ 3 | มัธยฐาน (Median) | เกณฑ์มาตรฐาน | สถานะ |
| --- | ---: | ---: | ---: | ---: | :---: | :---: |
| **A — เวลาโหลดหน้าแรก (Cold Cache → KPI & กราฟพร้อม)** | `358.1 ms` | `336.5 ms` | `355.4 ms` | **`355.4 ms`** (`0.36s`) | `≤ 3,000 ms` | **PASS** |
| **B — เวลาตอบสนองเมื่อเปลี่ยนตัวกรอง / รีเซ็ต** | `62.6 ms` | `63.7 ms` | `55.5 ms` | **`56.0`–`62.6 ms`** (`0.06s`) | `≤ 1,000 ms` | **PASS** |

*หมายเหตุผลลัพธ์จากไฟล์บันทึก [`p04_e2e_benchmark.json`](./p04_e2e_benchmark.json):*
- รอบทดสอบความเร็วภายในแอป (`window.__runBenchmark()`):
  - `A`: `[329, 25, 21] ms` (มัธยฐาน `25 ms`)
  - `B1` (กรอง Product + Year): `[24, 28, 21] ms` (มัธยฐาน `24 ms`)
  - `B2` (สลับมุมมอง + Drill-down + Reset): `[20, 22, 22] ms` (มัธยฐาน `22 ms`)
- ตรวจสอบข้อผิดพลาด: `console_errors = 0`, `failed_requests = 0`, และไม่พบ Horizontal Overflow ทั้งที่ `1366×768` และ `1920×1080`

---

## 3. คำสั่งรันทดสอบซ้ำ (Reproducibility)

```powershell
python "C:\Ai-udon l\scripts\verify_dashboard_e2e.py"
```
หรือกดปุ่ม **"ทดสอบความเร็ว 3 รอบ"** ในแถบสถานะด้านบนของเว็บแดชบอร์ดได้โดยตรง
