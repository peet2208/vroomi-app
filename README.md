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
```

### 2. สร้าง Google OAuth Client ID (ใน Google Cloud Console)
1. เข้า https://console.cloud.google.com/ → **APIs & Services → Credentials → Create Credentials → OAuth client ID** (เลือก **Web application**)
2. ใส่ **Authorized redirect URIs** เป็น:
   `https://<your-worker-domain>/auth/callback`
   (เช่น `https://vroomi-app.peet2208.workers.dev/auth/callback`)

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

