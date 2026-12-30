# AI-Udon-l — P04 CFPB Consumer Complaints (Lossless Cleaning & Audit)

โปรเจกต์ทำความสะอาด ตรวจสอบคุณภาพ และจัดทำเอกสารอ้างอิงสำหรับชุดข้อมูล **P04: CFPB Consumer Complaint Database** ตามเกณฑ์การแข่งขันรายการที่ 59 (ทักษะการวิเคราะห์ข้อมูล ระดับ ปวช.) ข้อ `3.5.1` และ `3.5.2.3` โดยคงจำนวนแถวครบถ้วน **100% (Lossless)**

## โครงสร้างไฟล์

```text
C:\Ai-udon l\
├── P04.csv                          # ต้นฉบับ (6.07 GB, gitignored)
├── data_cleaned\
│   ├── P04.csv                      # ไฟล์หลังคลีน (UTF-8, LF, gitignored)
│   └── P04_sample.csv               # ตัวอย่าง 1,000 แถวสำหรับตรวจเร็ว (tracked)
├── scripts\
│   └── clean_and_verify_p04.py      # สคริปต์คลีนแบบ Streaming + ตรวจซ้ำ 2 รอบ
├── reports\
│   ├── p04_cleaning_audit.json      # ผลตรวจเชิงลึกและ Reconciliation (JSON)
│   ├── P04_DATA_CLEANING_REPORT.md  # รายงาน Before–After, Outliers, Missing Patterns
│   └── P04_DATA_DICTIONARY.md       # พจนานุกรมข้อมูลครบทั้ง 15 คอลัมน์
├── requirements.txt                 # ใช้ Python Standard Library (>= 3.10) เท่านั้น
├── .gitignore                       # ป้องกันไฟล์ >100 MB เข้าสู่ GitHub
└── README.md
```

## ข้อกำหนดสภาพแวดล้อม (Environment)
- **Python:** `>= 3.10` (ทดสอบจริงบน `Python 3.14.10`)
- **Dependencies:** ไม่มีแพ็กเกจภายนอก (ใช้ Standard Library: `csv`, `array`, `datetime`, `hashlib`, `json`, `collections`, `argparse`, `os`, `sys`, `math`, `time`)

## วิธีรันซ้ำ (Reproducibility)

### 1. คลีนข้อมูล ตรวจซ้ำ 2 รอบ และสร้างรายงานทั้งหมดในคำสั่งเดียว
```powershell
python "C:\Ai-udon l\scripts\clean_and_verify_p04.py"
```

### 2. ตรวจสอบเฉพาะไฟล์ที่คลีนแล้ว (`--verify-only`)
```powershell
python "C:\Ai-udon l\scripts\clean_and_verify_p04.py" --verify-only
```

## หลักการคลีนข้อมูล (Zero-Error & Lossless Rules)
1. **ไม่ลบแถวและไม่เติมค่าขาดหายเป็นศูนย์:** รักษาข้อมูลต้นฉบับทุกแถวครบถ้วน และอธิบายเหตุผลของค่าขาดหาย (เช่น `Tags`, `Company public response`) แทนการลบทิ้ง
2. **มาตรฐานโครงสร้าง 15 คอลัมน์:** ตรวจสอบหัวตาราง UTF-8 (ถอด BOM ถ้ามี), ตัดช่องว่างหัว/ท้ายเซลล์ (`strip`), แปลง sentinel NA (`NA`, `N/A`, `NaN`, `null`) เป็นช่องว่าง `""`, ใช้ Line Ending `LF` (`\n`) และคงรหัสไปรษณีย์ (`ZIP code`) ที่มีเลข `0` นำหน้าหรือ `XX` เป็นข้อความ
3. **ยืนยันความถูกต้อง 2 รอบ (2-Pass Audit & Reconciliation):** ตรวจเทียบจำนวนแถว, Primary Key (`Complaint ID`), ยอดรวมตรวจสอบ (`sum(Complaint ID)`, `sum(processing_days)`, `Timely response? = Yes`), รูปแบบวันที่, ค่าผิดปกติ (Negative delay / IQR / Z-score) และรูปแบบการขาดหายร่วมกัน (Missing patterns) ให้ตรงกัน **0 Drift**
