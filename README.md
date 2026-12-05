# Vroomi — สมุดจดยอดคนขับ (Cloudflare Workers Edition)

ชุดไฟล์พร้อม Deploy ขึ้น Cloudflare Workers แบบฟรี 0 บาท พร้อมระบบดึงราคาน้ำมัน ปตท. อัตโนมัติทุกวันผ่าน Edge Cache (รองรับผู้ใช้งานพร้อมกันหลักพันถึงหลักหมื่นคนโดยไม่ยิงถล่มเว็บต้นทาง)

## โครงสร้างไฟล์
- `wrangler.toml` — ตั้งค่า Cloudflare Workers + Static Assets
- `src/worker.js` — API `/api/oil-prices` ดึงราคาน้ำมันจาก PTT OR และ Cache ไว้ 6 ชั่วโมง
- `public/index.html` — หน้าแอป Vroomi V1.1 ที่เชื่อมดึง `/api/oil-prices` อัตโนมัติตอนเปิดแอป
- `public/manifest.json` — รองรับการกด Add to Home Screen บนมือถือ

## วิธี Deploy ขึ้น Cloudflare Workers (เลือกได้ 2 วิธี)

### วิธีที่ 1: ผ่าน GitHub (ง่ายสุด อัปเดตอัตโนมัติ)
1. แตกไฟล์ ZIP นี้แล้วอัปขึ้น GitHub Repository ใหม่ (เช่น `vroomi-app`)
2. เข้า [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Import a repository**
3. เลือก Repo `vroomi-app` แล้วกด **Deploy** ได้เลย (Cloudflare จะอ่าน `wrangler.toml` ให้อัตโนมัติ)

### วิธีที่ 2: ผ่านคำสั่ง Wrangler CLI
```bash
npx wrangler login
npx wrangler deploy
```

## การทดสอบ API ราคาน้ำมันหลัง Deploy
เปิดลิงก์ `https://<your-worker>.workers.dev/api/oil-prices` บนเบราว์เซอร์ จะเห็น JSON ราคาน้ำมันล่าสุดของวันนั้นทันที
