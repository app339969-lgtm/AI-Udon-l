# พจนานุกรมข้อมูล (Data Dictionary) — P04: CFPB Consumer Complaint Database

> **ไฟล์คลีน:** `data_cleaned/P04.csv` | **จำนวนเรคอร์ด:** 19,988,450 แถว × 15 คอลัมน์ | **หน่วยของ 1 แถว (Grain):** 1 ข้อร้องเรียนของผู้บริโภค (`Complaint ID`)

| # | ชื่อคอลัมน์ | ความหมาย | ชนิดข้อมูล | หน่วย / โดเมน | Non-Null | Missing (%) | ตัวอย่างค่าจริง |
| ---: | --- | --- | --- | --- | ---: | ---: | --- |
| 1 | `Date received` | วันที่ CFPB ได้รับข้อร้องเรียนจากผู้บริโภค | `date (YYYY-MM-DD)` | YYYY-MM-DD | 19,988,450 | 0 (0.00%) | `2023-08-11`, `2024-09-03`, `2024-10-08` |
| 2 | `Product` | ประเภทผลิตภัณฑ์หรือบริการทางการเงินหลักที่ถูกร้องเรียน | `string (categorical)` | หมวดผลิตภัณฑ์ทางการเงิน | 19,988,450 | 0 (0.00%) | `Credit reporting, credit repair services, ...`, `Credit reporting or other personal consume...`, `Student loan` |
| 3 | `Sub-product` | รายละเอียดผลิตภัณฑ์ย่อยภายใต้ Product (บางผลิตภัณฑ์ไม่มีข้อย่อย) | `string (categorical)` | หมวดผลิตภัณฑ์ย่อย | 19,753,175 | 235,275 (1.18%) | `Credit reporting`, `Federal student loan servicing`, `Credit card debt` |
| 4 | `Issue` | ประเด็นปัญหาหลักที่ผู้บริโภคร้องเรียน | `string (categorical)` | หมวดหัวข้อปัญหา | 19,988,444 | 6 (0.00%) | `Incorrect information on your report`, `Dealing with your lender or servicer`, `Improper use of your report` |
| 5 | `Sub-issue` | รายละเอียดปัญหาย่อยภายใต้ Issue (บางหัวข้อไม่มีปัญหาย่อย) | `string (categorical)` | หมวดหัวข้อปัญหาย่อย | 19,028,158 | 960,292 (4.80%) | `Information belongs to someone else`, `Account information incorrect`, `Public record information inaccurate` |
| 6 | `Company public response` | คำชี้แจงสาธารณะที่บริษัทเลือกเผยแพร่ (คอลัมน์ทางเลือก) | `string (categorical)` | ข้อความคำชี้แจงสาธารณะ | 11,104,440 | 8,884,010 (44.45%) | `Company has responded to the consumer and ...`, `Company believes it acted appropriately as...`, `Company can't verify or dispute the facts ...` |
| 7 | `Company` | ชื่อบริษัทหรือสถาบันการเงินที่ถูกร้องเรียน | `string (entity)` | ชื่อองค์กร/สถาบันการเงิน | 19,988,450 | 0 (0.00%) | `Experian Information Solutions Inc.`, `TRANSUNION INTERMEDIATE HOLDINGS, INC.`, `EQUIFAX, INC.` |
| 8 | `State` | รหัสรัฐ ดินแดน หรือรหัสไปรษณีย์ทหารของสหรัฐฯ | `string (code)` | รหัสรัฐ 2 ตัวอักษร (USPS) | 19,923,859 | 64,591 (0.32%) | `TX`, `SC`, `CA` |
| 9 | `ZIP code` | รหัสไปรษณีย์คงเลข 0 นำหน้า (บางส่วนปกปิด 2 หลักท้ายเป็น XX) | `string (code)` | รหัส 5 หลัก หรือปกปิด XX | 19,983,843 | 4,607 (0.02%) | `75234`, `782XX`, `29577` |
| 10 | `Tags` | แท็กกลุ่มผู้ร้องเรียนเฉพาะ (มีค่าเฉพาะเมื่อผู้ยื่นระบุเข้าข่าย) | `string (categorical)` | Older American / Servicemember | 854,119 | 19,134,331 (95.73%) | `Older American`, `Servicemember`, `Older American, Servicemember` |
| 11 | `Submitted via` | ช่องทางการยื่นข้อร้องเรียนเข้าสู่ CFPB | `string (categorical)` | Web / Phone / Referral / ... | 19,988,450 | 0 (0.00%) | `Web`, `Postal mail`, `Phone` |
| 12 | `Date sent to company` | วันที่ CFPB ส่งต่อข้อร้องเรียนไปยังบริษัท | `date (YYYY-MM-DD)` | YYYY-MM-DD | 19,988,450 | 0 (0.00%) | `2023-08-11`, `2024-09-03`, `2024-10-09` |
| 13 | `Company response to consumer` | สถานะคำตอบ/การปิดเรื่องของบริษัทต่อผู้บริโภค | `string (categorical)` | หมวดผลการตอบกลับ | 19,988,429 | 21 (0.00%) | `Closed with explanation`, `Closed with non-monetary relief`, `Untimely response` |
| 14 | `Timely response?` | ตัวชี้วัดว่าบริษัทตอบกลับภายในกำหนดเวลา (SLA) หรือไม่ | `string (binary)` | Yes / No | 19,988,450 | 0 (0.00%) | `Yes`, `No` |
| 15 | `Complaint ID` | รหัสอ้างอิงเฉพาะของข้อร้องเรียนแต่ละรายการ | `integer (Primary Key)` | จำนวนเต็มบวกไม่ซ้ำ | 19,988,450 | 0 (0.00%) | `7385283`, `7385802`, `7385801` |

## หมายเหตุเชิงโครงสร้างและการตีความ (Domain Notes)
- **Primary Key (`Complaint ID`):** ใช้ระบุเอกลักษณ์ของ 1 แถว (`100%` ไม่ซ้ำกัน) และคงค่าเป็นจำนวนเต็ม/รหัสอ้างอิงตลอดทั้งกระบวนการ
- **`ZIP code`:** คงชนิดข้อมูลเป็น `string` เพื่อรักษาเลข `0` นำหน้า (เช่น รหัสไปรษณีย์แถบตะวันออกเฉียงเหนือของสหรัฐฯ) และการปกปิดข้อมูลส่วนบุคคลด้วย `XX` (เช่น `782XX`) ตามต้นทาง CFPB
- **`Tags` และ `Company public response`:** เป็นฟิลด์ทางเลือกในแบบฟอร์ม CFPB จึงมีอัตราค่าว่างสูงโดยธรรมชาติ (อธิบายข้อยกเว้นในรายงานการคลีนโดยไม่เติมค่าเทียม)
- **`Date received` และ `Date sent to company`:** ใช้รูปแบบมาตรฐาน ISO-8601 (`YYYY-MM-DD`) สำหรับคำนวณตัวแปรสืบเนื่อง `processing_days = Date sent to company - Date received`
