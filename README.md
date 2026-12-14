# Vroomi V2 — สมุดจดยอดคนขับ (100% Cloudflare Workers + D1 + Google Sync)

รันทั้งหมดบน **Cloudflare อย่างเดียว 100%** (ไม่ต้องใช้ Supabase หรือฐานข้อมูลภายนอก ไม่หลับ 24 ชม. ฟรีตลอดไป)

## ฟีเจอร์หลัก
- จดยอดคนขับใน 10 วินาที (โหมดตามระยะทาง & โหมดกรอกบิลเติมจริง, หลายกะต่อวัน, ค่าเช่าระดับวันไม่หักซ้ำ, แยกเงินสดกับค่าเสื่อม)
- โหมดกลางคืนถนอมสายตา (Warm Dark Mode)
- การ์ดราคาน้ำมันวันนี้ (ดึงสดจาก ปตท. + สำรองบางจาก + Edge Cache 6 ชม. + Cache บนมือถือวันละครั้ง)
- ระบบดูแลรถ & เตือนเช็กระยะ (น้ำมันเครื่อง / ยาง / พ.ร.บ. / ประกัน) + ศูนย์เบอร์ฉุกเฉิน SOS แบบ Offline 100%
- ปุ่มเลี้ยงกาแฟผู้พัฒนา (TrueMoney QR)
- **Google Cloud Sync ผ่าน Cloudflare D1** (Guest-First ใช้ได้เลยไม่ต้องล็อกอิน และกดผูก Google ทีหลังเพื่อซิงก์ข้ามเครื่องได้)

## วิธีเปิดใช้งาน Google Cloud Sync บน Cloudflare D1 (ทำครั้งเดียว)

### 1. สร้างฐานข้อมูล Cloudflare D1 และรันตาราง
```bash
npx wrangler d1 create vroomi-db
```
นำ `database_id` ที่ได้มาเปิดคอมเมนต์และวางใน `wrangler.toml` จากนั้นสร้างตาราง:
```bash
npx wrangler d1 execute vroomi-db --remote --file=./schema.sql
npx wrangler d1 migrations apply vroomi-db --remote --config wrangler.toml
```

### 2. สร้าง Google OAuth Client ID (ใน Google Cloud Console)
1. เข้า https://console.cloud.google.com/ → **APIs & Services → Credentials → Create Credentials → OAuth client ID** (เลือก **Web application**)
2. ใส่ทั้งสอง URL ใน **Authorized redirect URIs** ของ OAuth Client ที่ Production ใช้
   - `https://vroomi.app/auth/callback`
   - `https://vroomi-app.peet2208.workers.dev/auth/callback`

Worker จะใช้ origin ของคำขอทั้งตอนส่งผู้ใช้เข้า Google และตอนแลก authorization code ส่วน Staging ใช้ OAuth Client และ callback ของโดเมนทดสอบตามที่ตั้งไว้

### 3. ตั้งค่า Secrets บน Cloudflare Workers (Dashboard หรือ CLI)
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
```
*(สำหรับ `SESSION_SECRET` ใส่ข้อความสุ่มยาวๆ 32+ ตัวอักษรอะไรก็ได้)*

### 4. Deploy
```bash
npx wrangler deploy
```

## โดเมนหลักและลิงก์แนะนำ

- เว็บหลัก คู่มือ และนโยบายความเป็นส่วนตัวใช้ `https://vroomi.app` เว็บเดิมยังเปิด Guest ได้บน origin เดิม เมื่อต้องการย้าย ให้ซิงก์ผ่าน Google หรือส่งออก JSON จากเว็บเดิม แล้วลงชื่อเข้าใช้บัญชีเดิมหรือนำเข้าไฟล์ที่เว็บใหม่
- สำหรับฐานที่ใช้งานอยู่ ให้รัน `npx wrangler d1 migrations apply vroomi-db --remote --config wrangler.toml` ก่อนปล่อยโค้ดที่มี `/go/` บน Production ส่วน Staging ให้ใช้ชื่อฐานและไฟล์ config ของ Staging ที่มีอยู่
- ใช้ `https://vroomi.app/go/rider1` เป็นตัวอย่างลิงก์สำหรับอินฟลูเอนเซอร์ รหัสใช้ตัวอักษรอังกฤษ ตัวเลข `-` หรือ `_` ยาว 1–64 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข และจัดเก็บเป็นตัวพิมพ์เล็ก
- ลิงก์พาไป `/guide` ทันที และ D1 นับยอดเปิดแบบรวมตามรหัส คำขอ HEAD และคำขอที่ระบุว่าเป็น prefetch จะข้ามการนับ ยอดนับคือจำนวนครั้งที่เปิดลิงก์ จึงอาจรวมการเปิดซ้ำหรือการเปิดโดยบอต

```bash
npx wrangler d1 execute vroomi-db --remote --config wrangler.toml --command "SELECT code, click_count, last_clicked_at FROM campaign_clicks ORDER BY click_count DESC, code"
```

## ระบบรับฟีดแบ็ก / แจ้งปัญหา (`/api/feedback`)
- ฟีดแบ็กที่ผู้ใช้ส่งจากในแอปจะถูกบันทึกลงตาราง `feedback` บน **Cloudflare D1** โดยอัตโนมัติ (ไม่ต้องล็อกอินก็ส่งได้)
- ดูฟีดแบ็กล่าสุดจาก CLI:
```bash
npx wrangler d1 execute vroomi-db --remote --command "SELECT id, category, message, contact, datetime(created_at/1000, 'unixepoch', '+7 hours') AS th_time FROM feedback ORDER BY created_at DESC LIMIT 20"
```
- *(ทางเลือก)* หากต้องการให้เด้งแจ้งเตือนเข้า **Telegram** ทันทีที่มีคนส่งฟีดแบ็ก ให้ตั้ง Secrets เพิ่ม:
```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

