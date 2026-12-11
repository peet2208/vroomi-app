import { readFile, writeFile } from 'node:fs/promises';
const path = new URL('../public/data/hotspots.json', import.meta.url);
const raw = JSON.parse(await readFile(path,'utf8'));
const now = Date.now();
const date = new Date(now+7*3600000).toISOString().slice(0,10);
const next = new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const validTime = x => /^([01]\d|2[0-3]):[0-5]\d$/.test(x||'');
const newData = {
  schemaVersion:1,
  notes:'ข้อมูลจากไฟล์กลางเท่านั้น ไม่ใช่ข้อมูลสดเมื่อไม่มีแหล่งที่ยืนยัน',
  airports:(Array.isArray(raw.airports)?raw.airports:[]).filter(a=>['BKK','DMK'].includes(a.id)).map(a=>{
    const v={id:a.id,name:a.name,peaks:Array.isArray(a.peaks)?a.peaks.slice(0,3):[]};
    const updated=Date.parse(a.updatedAt);
    if(Number.isFinite(updated)&&updated<=now+300000&&now-updated<5400000&&Number.isFinite(a.arrivalsNextHour)&&a.arrivalsNextHour>=0&&validTime(a.crowdFrom)){
      Object.assign(v,{updatedAt:a.updatedAt,arrivalsNextHour:a.arrivalsNextHour,crowdFrom:a.crowdFrom});
    }
    return v;
  }),
  events:(Array.isArray(raw.events)?raw.events:[]).filter(e=>
    e.verified===true && [date,next].includes(e.date) && validTime(e.endTime) &&
    typeof e.title==='string' && typeof e.venue==='string' && e.title.length<=180 && e.venue.length<=180
  ).map(e=>({date:e.date,title:e.title,venue:e.venue,endTime:e.endTime,verified:true}))
};
await writeFile(path,JSON.stringify(newData,null,2)+'\n');
console.log('Validated public hotspot data for',date,'events:',newData.events.length);
