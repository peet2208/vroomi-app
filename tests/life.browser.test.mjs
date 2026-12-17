import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { previewServer } from '../scripts/life-preview.mjs';
const {chromium} = await import(process.env.VROOMI_PLAYWRIGHT ? pathToFileURL(process.env.VROOMI_PLAYWRIGHT).href : 'playwright');
const browser = await chromium.launch({executablePath:process.env.VROOMI_CHROME});
after(()=>browser.close());

async function launch(t, enabled=true, width=360) {
  const server=previewServer(enabled);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:{width,height:810},serviceWorkers:'block',reducedMotion:'reduce'});
  t.after(async()=>{ await context.close(); server.close(); });
  await context.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue() : route.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{errors.push('dialog');d.dismiss();});
  page.on('console',msg=>{if(msg.text().includes('violates the following Content Security Policy')) errors.push(msg.text());});
  t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(url+'/?life=1');
  return page;
}

test('default driver, query cannot opt in, switch keeps draft and causes no Life writes',async t=>{
  for (const enabled of [false,true]) {
    const page=await launch(t,enabled);
    await page.waitForFunction(()=>localStorage.getItem('vroomi_trust_active_v1'));
    const life=page.locator('#vroomi-life');
    await page.locator('#view-today').waitFor();
    if (enabled) {
      await page.locator('#inp-payout').fill('12345');
      await life.getByText('ชีวิตส่วนตัว',{exact:true}).first().click();
      await life.getByText(/ยังไม่ได้ซิงก์/).waitFor();
      assert.equal(await page.locator('#view-today').isVisible(),false);
      await life.getByText('งานขับรถ',{exact:true}).click();
      assert.equal(await page.locator('#inp-payout').inputValue(),'12345');
    } else assert.equal(await life.count(),0);
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('vroomi_life'))),false);
  }
});

const lifeUI = page => {
  const root=page.locator('#vroomi-life');
  const click=name=>root.getByRole('button',{name,exact:true}).click();
  const fill=(label,value)=>root.getByLabel(label,{exact:true}).fill(value);
  const balance=async text=>{
    await page.waitForFunction(t=>document.querySelector('.life-amount')?.innerText===t,text);
    assert.equal(await root.locator('.life-amount').innerText(),text);
  };
  return {root,click,fill,balance};
};

test('salary confirmation, edit, delete, undo, bill, reload, cancel, no markup execution',async t=>{
  const page=await launch(t,true,320);
  const {root,click,fill,balance}=lifeUI(page);
  await click('ชีวิตส่วนตัว');
  await click('+ จดรายรับ');
  await root.locator('select').selectOption('expected');
  await fill('จำนวนเงิน (บาท)','18000');
  await click('บันทึก');
  await balance('0 บาท');
  await click('ยืนยันรับเงิน');
  await fill('จำนวนเงิน (บาท)','17000');
  await click('ยืนยันรับเงิน');
  await balance('17,000 บาท');
  await click('แก้ไข');
  await fill('จำนวนเงิน (บาท)','18000');
  await click('บันทึก');
  await click('ลบ');
  await balance('0 บาท');
  await click('ย้อนกลับ');
  await balance('18,000 บาท');
  await click('จัดการบิลประจำเดือน ›');
  await click('+ เพิ่มบิลประจำ');
  await fill('ชื่อบิล','<img src=x onerror=alert(1)>');
  await fill('ยอดตามแผน (บาท)','21000');
  await fill('ครบกำหนดวันที่ (1–31)','31');
  await click('บันทึกบิล');
  await click('จ่ายบิล');
  await fill('ยอดจ่ายจริง (บาท)','20000');
  await click('ยืนยันจ่ายแล้ว');
  await root.getByText('ยกเลิกการจ่าย').waitFor();
  await page.reload();
  await click('ชีวิตส่วนตัว');
  await balance('-2,000 บาท');
  assert.equal(await root.locator('img').count(),0);
  assert.equal(await root.getByText('<img src=x onerror=alert(1)>').count(),1);
  await click('จัดการบิลประจำเดือน ›');
  assert.equal(await root.getByRole('button',{name:'จ่ายบิล',exact:true}).count(),0);
  await click('ยกเลิกการจ่าย');
  await click('‹ กลับหน้าสรุป');
  await balance('18,000 บาท');
});
