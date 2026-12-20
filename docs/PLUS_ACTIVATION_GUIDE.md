# Vroomi Plus — 5-Second CEO Supporter Activation Guide (D1)

สำหรับเปิดสิทธิ์ **Vroomi Plus 1 ปี (249 บาท/ปี)** ใน Cloudflare D1 (`plus_entitlements`) หลังตรวจสอบสลิปทาง LINE OA ของ Vroomi

- **Staging DB**: `vroomi-db-staging` (`--env staging`) — ใช้ทดสอบ UAT
- **Production DB**: `vroomi-db` — **LOCKED จนกว่าจะได้รับอนุมัติ Release B**

---

## วิธีที่ 1: ใช้สคริปต์สำเร็จรูป (แนะนำ — เร็วและปลอดภัยที่สุด)

สคริปต์ [`scripts/activate-plus.mjs`](../scripts/activate-plus.mjs) ตั้งค่าเริ่มต้นเป็น **Staging** เสมอ และบังคับใส่ `--confirm-production` หากจะเขียนลง Production

### เปิดสิทธิ์ Plus 1 ปี ด้วย `google_sub` (Staging)
```bash
node scripts/activate-plus.mjs --sub "<GOOGLE_SUB>" --note "LINE OA slip 249 THB"
```

### หรือค้นหาจากอีเมล Google ที่ลูกค้าใช้ล็อกอิน Vroomi แล้วเปิดสิทธิ์ทันที (Staging)
```bash
node scripts/activate-plus.mjs --email "driver@example.com" --note "LINE OA slip 249 THB"
```

### ตรวจสอบสถานะสิทธิ์ปัจจุบันของบัญชี
```bash
node scripts/activate-plus.mjs --sub "<GOOGLE_SUB>" --status
```

### ยกเลิก/คืนค่ากลับเป็น Free (คงประวัติการใช้สิทธิ์ทดลอง 7 วันเดิมไว้)
```bash
node scripts/activate-plus.mjs --sub "<GOOGLE_SUB>" --revoke --note "Refund / Manual revoke"
```

### ทดสอบดูคำสั่งก่อนรันจริง (`--dry-run`)
```bash
node scripts/activate-plus.mjs --sub "<GOOGLE_SUB>" --dry-run
```

> หากต่ออายุให้สมาชิกเดิมที่สิทธิ์ยังไม่หมดอายุ สคริปต์จะ **บวกเพิ่มอีก 365 วันต่อจากวันหมดอายุเดิม** ให้โดยอัตโนมัติ

---

## วิธีที่ 2: รันคำสั่ง `wrangler d1 execute` โดยตรง (1 บรรทัด)

### 1. ค้นหา `google_sub` จากอีเมล (กรณีลูกค้าส่งแค่อีเมลมาทาง LINE OA)
```bash
npx wrangler d1 execute vroomi-db-staging --env staging --remote --command \
  "SELECT google_sub, email, name FROM user_sync WHERE lower(email) = lower('driver@example.com');"
```

### 2. เปิดสิทธิ์ Plus 1 ปี (365 วัน) ใน 5 วินาที (Staging)
```bash
npx wrangler d1 execute vroomi-db-staging --env staging --remote --command \
  "INSERT INTO plus_entitlements (google_sub, plan_status, plus_expires_at, ai_daily_count, ai_daily_date, ai_total_count, activated_by, note, updated_at) VALUES ('<GOOGLE_SUB>', 'plus', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days'), 0, NULL, 0, 'ceo-line-oa', 'Supporter 249 THB/yr', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(google_sub) DO UPDATE SET plan_status = 'plus', plus_expires_at = CASE WHEN plus_entitlements.plus_expires_at IS NOT NULL AND julianday(plus_entitlements.plus_expires_at) > julianday('now') THEN strftime('%Y-%m-%dT%H:%M:%fZ', plus_entitlements.plus_expires_at, '+365 days') ELSE strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days') END, activated_by = excluded.activated_by, note = excluded.note, updated_at = excluded.updated_at;"
```

### 3. ยืนยันผลลัพธ์
```bash
npx wrangler d1 execute vroomi-db-staging --env staging --remote --command \
  "SELECT google_sub, plan_status, trial_expires_at, plus_expires_at, ai_daily_count, ai_total_count, activated_by, note FROM plus_entitlements WHERE google_sub = '<GOOGLE_SUB>';"
```

---

## การตั้งค่า PromptPay QR และ Kill Switch (Environment Variables)

ตั้งค่าผ่าน `[env.staging.vars]` ใน `wrangler.toml` (หรือ Worker vars เมื่ออนุมัติ Production):

| ตัวแปร | ค่าเริ่มต้น | หน้าที่ |
| --- | --- | --- |
| `PLUS_TRIAL_OPTIN_ENABLED` | `"1"` (Staging) / ปิด (Prod) | **Kill Switch หลัก** ปิดเป็น `"0"` เพื่อซ่อนปุ่มทดลองและปิด `/api/plus-trial` ทันที |
| `AI_SCAN_ENABLED` | `"1"` (Staging) | **AI Kill Switch** ปิดเป็น `"0"` เพื่อหยุดเรียก Gemini API ทันทีโดยไม่กระทบฟีเจอร์ฟรี |
| `PLUS_TRIAL_IMAGES` | `"5"` | โควตาสแกนภาพ AI ต่อคนต่อวัน (ตัดรอบเที่ยงคืนเวลาไทย UTC+7) |
| `PLUS_GLOBAL_IMAGES` | `"100"` | เพดานรวมทั้งระบบต่อวัน (UTC+7) ป้องกันค่า API บานปลาย |
| `PLUS_LINE_OA_URL` | `https://lin.ee/759yQP1` | ลิงก์ LINE OA ของ Vroomi ในหน้าอัปเกรด |
| `PLUS_PROMPTPAY_QR_PATH` | *(ว่าง = แสดงกล่อง Fallback)* | พาธรูป QR พร้อมเพย์ เช่น `/assets/plus-promptpay-qr.webp` เมื่ออัปโหลดไฟล์แล้ว |
| `PLUS_PREVIEW_SUBS` | *(Worker Secret)* | รายชื่อ `google_sub` ของเจ้าของระบบ/ผู้ทดสอบ (ได้สิทธิ์ `preview` โดยไม่เสียสิทธิ์ทดลอง) |

> **ข้อควรระวังด้านความปลอดภัย:** หลังใช้งาน `wrangler` เสร็จ ให้รัน `npx wrangler logout` ทุกครั้ง และห้ามเก็บ `google_sub` หรืออีเมลของผู้ใช้จริงลงใน Git commit
