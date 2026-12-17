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

test('whole-month goal reuses actuals once, zero days and coverage stay advisory',async t=>{
  const page=await launch(t);
  const {click,fill,root}=lifeUI(page);
  await click('ชีวิตส่วนตัว');
  await click('+ จดรายรับ');
  await root.locator('select').selectOption('salary');
  await fill('จำนวนเงิน (บาท)','18000');
  await click('บันทึก');
  await click('เดือนนี้ต้องหาเงินเพิ่มอีกเท่าไร?');
  assert.equal(await root.getByLabel('เงินเดือนสุทธิทั้งเดือน').inputValue(),'18000');
  const before=await page.evaluate(()=>localStorage.getItem('vroomi_cfg_v1'));
  await fill('กันจากงานขับรถแล้ว','2000');
  await fill('บิลประจำเดือนทั้งหมด','14000');
  await fill('ค่าใช้จ่ายอื่นทั้งเดือน','8000');
  await fill('เป้าหมายเงินเก็บ','5000');
  const calculate=async days=>{
    await fill('วันที่วางแผนออกขับที่เหลือ',days);
    await click('คำนวณ');
  };
  await calculate('12');
  for (const text of ['27,000 บาท','20,000 บาท','7,000 บาท','เฉลี่ยวันละ 584 บาท'])
    await root.getByText(text,{exact:true}).waitFor();
  await calculate('0');
  await root.getByText(/ไม่มีวันออกขับเหลือ/).waitFor();
  assert.doesNotMatch(await root.innerText(),/NaN|Infinity|เฉลี่ยวันละ 0/);
  await fill('รายได้เสริมสุทธิทั้งเดือน','7000');
  await calculate('0');
  await root.getByText(/ครอบคลุมเป้าหมายแล้ว/).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('vroomi_cfg_v1')),before);
});

import { readFile, mkdir } from 'node:fs/promises';
import { entry, saveBill } from '../public/vroomi-life.js';

const day='2026-12-17';
const fixedTime=new Date(day+'T06:00:00Z');
const shifts=['g95','ev_home','lpg'].map((fuelId,i)=>({
  id:101+i,isoDate:[day,'2026-12-16','2026-12-01'][i],platform:'Grab',mode:'auto',
  hours:3,km:30,unitPrice:15,effUsed:10,payout:1000,tip:50,extra:30,wearCost:40,
  energyCost:100+i*10,cashFlow:920-i*10,net:880-i*10,fuelId
}));
const inputs={
  vroomi_cfg_v1:{dailyGoal:1100,dailyGoalsByDate:{[day]:1350},goalOn:true},
  vroomi_logs_v1:shifts,
  vroomi_daily_fixed_v1:{[day]:75},
  vroomi_daily_tax_v1:{[day]:15}
};
async function seed(page,data=inputs) {
  await page.clock.setFixedTime(fixedTime);
  await page.evaluate(data=>{
    for(const [key,value] of Object.entries(data)) localStorage.setItem(key,JSON.stringify(value));
  },data);
  await page.goto(new URL('/?plus=preview',page.url()).href);
  await page.waitForFunction(()=>document.querySelector('#goal-target-lbl').textContent.includes('1,350'));
}
async function driverReport(t,enabled) {
  const page=await launch(t,enabled,390);
  await seed(page);
  const {click,root,balance,fill}=lifeUI(page);
  const snap=()=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),Object.keys(inputs));
  const before=await snap();
  if (enabled) {
    await click('ชีวิตส่วนตัว');
    await root.getByText('2,520 บาท',{exact:true}).waitFor();
    await balance('0 บาท');
    await click('กันเงินจากงานขับรถ');
    await fill('จำนวนเงิน (บาท)','500');
    await click('บันทึก');
    await balance('500 บาท');
    await click('งานขับรถ');
    assert.deepEqual(await snap(),before);
  }
  const texts=selector=>page.locator(selector).allTextContents();
  const daily=await texts('#today-summary-text,#today-summary-sub,#goal-target-lbl');
  assert.match(daily.join(' '),/1,350/);
  assert.match(daily.join(' '),/790/);
  assert.match(daily.join(' '),/1,050/);
  await page.click('#tab-btn-history');
  const summary=()=>texts('#sum-total-net,#sum-cash-sub,#sum-gross-income,#sum-total-deductions');
  await page.click('[data-filter="7d"]');
  const weekly=await summary();
  assert.match(weekly.join(' '),/1,660/);
  await page.click('[data-filter="month"]');
  const month=await summary();
  assert.match(month.join(' '),/2,520/);
  assert.match(month.join(' '),/2,655/);
  const download=page.waitForEvent('download');
  await page.click('#btn-export-csv');
  const csv=await readFile(await (await download).path(),'utf8');
  assert.equal(csv.trim().split('\n').length,4);
  await page.click('#plus-print-open');
  await page.selectOption('#plus-print-period','all');
  await page.evaluate(()=>{window.print=()=>{};});
  await page.click('#plus-print-button');
  const report=await texts('#plus-print-sheet tbody tr');
  assert.match(report.join(' ').replaceAll(',',''),/2520/);
  const pdf=await page.pdf({preferCSSPageSize:true});
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  return {before,daily,weekly,month,csv,report};
}
test('same three fuels, tips, wear, installments, tax, daily goal, week/month, CSV and PDF with Life OFF/ON',async t=>{
  const baseline=await driverReport(t,false);
  assert.deepEqual(await driverReport(t,true),baseline);
});

const screen=async(page,name)=>{
  if (!process.env.LIFE_SCREENSHOTS) return;
  const dir=process.env.LIFE_SCREENSHOTS;
  await mkdir(dir,{recursive:true});
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled'});
};
function synthetic() {
  const d={version:1,scope:'legacy',revision:crypto.randomUUID(),bills:[],entries:[]};
  for(const [kind,name,amount] of [['salary','เงินเดือน',18000],['transfer','กันจากงานขับรถ',2000],
    ['expense','ข้าวกลางวัน',80],['income','ขายของวันหยุด',1200]]) {
    d.entries.push(entry({kind,name,date:day,amount:amount*100,category:kind==='expense'?'อาหารและเครื่องดื่ม':''}));
  }
  for(const [name,amount,due] of [['ค่าห้อง',8500,5],['ค่าไฟ',1500,20],['ให้ครอบครัว',4000,31]]) {
    saveBill(d,{name,amount:amount*100,day:due,start:'2026-12',active:true});
  }
  return d;
}
test('driver evidence flag OFF',async t=>{
  const page=await launch(t,false,390);
  await seed(page);
  assert.equal(await page.locator('#vroomi-life').count(),0);
  await screen(page,'01-driver');
});
for(const width of [320,360,390,1280]) test('Life layout, focus, keyboard height and shield '+width,async t=>{
  const page=await launch(t,true,width);
  const {root,click,fill}=lifeUI(page);
  await seed(page,{...inputs,'vroomi_life_v1:legacy':synthetic()});
  const inspect=async name=>{
    assert.deepEqual(await root.evaluate(node=>{
      const issues=[];
      if(document.documentElement.scrollWidth>innerWidth) issues.push('page');
      for(const e of node.querySelectorAll('button,input,select,h1,strong,label')) {
        const r=e.getBoundingClientRect();
        if(!r.width) continue;
        if(r.left<0 || r.right>innerWidth+1 || (e.matches('button,input,select') && r.height<44))
          issues.push(e.tagName+':'+e.textContent);
      }
      return issues;
    }),[]);
    if(width===390 && name) await screen(page,name);
  };
  await root.getByText('ชีวิตส่วนตัว').focus();
  await page.keyboard.press('Enter');
  await root.getByText('21,120 บาท',{exact:true}).waitFor();
  await inspect('02-dashboard');
  await page.keyboard.press('Tab');
  assert.ok(await root.locator(':focus-visible').count());
  await click('− จดรายจ่าย');
  await fill('ชื่อรายการ','อาหารเช้า');
  await fill('จำนวนเงิน (บาท)','65');
  await inspect('03-expense');
  await page.setViewportSize({width,height:340});
  await fill('หมายเหตุ (ไม่บังคับ)','ทดสอบ');
  await inspect();
  await click('งานขับรถ');
  await click('ชีวิตส่วนตัว');
  assert.equal(await root.getByLabel('ชื่อรายการ').inputValue(),'อาหารเช้า');
  await click('ยกเลิก');
  await page.setViewportSize({width,height:810});
  await click('จัดการบิลประจำเดือน ›');
  await inspect('04-bills');
  await click('‹ กลับหน้าสรุป');
  await click('เดือนนี้ต้องหาเงินเพิ่มอีกเท่าไร?');
  await fill('ค่าใช้จ่ายอื่นทั้งเดือน','8000');
  await fill('เป้าหมายเงินเก็บ','5000');
  await fill('วันที่วางแผนออกขับที่เหลือ','12');
  await click('คำนวณ');
  await inspect('05-plan');
  await click('ยกเลิก');
  await click('งานขับรถ');
  if (!await page.locator('body').evaluate(b=>b.classList.contains('dark-mode'))) await page.click('#btn-dark-toggle');
  await click('ชีวิตส่วนตัว');
  await page.locator('body.dark-mode.eye-shield-on').waitFor();
  await inspect('06-dark');
});

test('expense CRUD, unsafe text, backup, explicit Life-only erase, restore and flag OFF retention',async t=>{
  const page=await launch(t,true);
  const {root,click,fill,balance}=lifeUI(page);
  const canary='private-fixture-907';
  const leaks=[];
  page.on('request',r=>{
    if ((r.url()+(r.postData()||'')).includes(canary) || r.url().includes('/api/ai-scan')) leaks.push('request');
  });
  page.on('console',m=>{if(m.text().includes(canary)) leaks.push('console');});
  await seed(page);
  await click('ชีวิตส่วนตัว');
  await click('− จดรายจ่าย');
  await fill('ชื่อรายการ',canary+'<svg onload=alert(1)>');
  await fill('หมายเหตุ (ไม่บังคับ)','<img src=x onerror=alert(1)>');
  await fill('จำนวนเงิน (บาท)','42.35');
  await click('บันทึก');
  await balance('-42.35 บาท');
  assert.equal(await root.locator('svg,img').count(),0);
  await click('แก้ไข');
  await fill('จำนวนเงิน (บาท)','45');
  await click('บันทึก');
  await balance('-45 บาท');
  await click('ลบ');
  await balance('0 บาท');
  await click('ย้อนกลับ');
  await balance('-45 บาท');
  await click('สำรอง / กู้คืน / ลบข้อมูล');
  const download=page.waitForEvent('download');
  await click('สำรองเป็นไฟล์ JSON');
  const path=await (await download).path();
  const backup=JSON.parse(await readFile(path,'utf8'));
  assert.equal(backup.entries.length,1);
  assert.equal(backup.logs,undefined);
  const driver=await page.evaluate(()=>localStorage.getItem('vroomi_logs_v1'));
  await click('ลบข้อมูลชีวิตส่วนตัว');
  await fill('พิมพ์ ลบ เพื่อยืนยัน','ลบ');
  await click('ยืนยันลบ');
  await balance('0 บาท');
  assert.equal(await page.evaluate(()=>localStorage.getItem('vroomi_logs_v1')),driver);
  await click('สำรอง / กู้คืน / ลบข้อมูล');
  await root.locator('input[type=file]').setInputFiles(path);
  await click('ยืนยันกู้คืน');
  await balance('-45 บาท');
  const raw=()=>page.evaluate(()=>localStorage.getItem('vroomi_life_v1:legacy'));
  const before=await raw();
  assert.ok(before.includes(canary));
  await page.route('**/?*',route=>route.fulfill({path:'public/index.html',contentType:'text/html; charset=utf-8'}));
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#goal-target-lbl').textContent.includes('1,350'));
  assert.equal(await root.count(),0);
  assert.equal(await raw(),before);
  assert.deepEqual(leaks,[]);
});

test('synthetic A → B → logout → A never mixes workspaces or sends Life through sync',async t=>{
  const page=await launch(t);
  const {click,fill,balance,root}=lifeUI(page);
  let owner='A';
  const payloads=[];
  await page.route('**/api/me',route=>route.fulfill({json:owner?
    {configured:true,loggedIn:true,user:{id:owner,sub:owner}}:{configured:true,loggedIn:false}}));
  await page.route('**/api/sync',route=>{
    if(route.request().method()==='POST') payloads.push(route.request().postData());
    return route.fulfill({json:{ok:true,owner,accountId:owner,updatedAt:101,payload:{}}});
  });
  await page.addLocatorHandler(page.locator('#trust-import-modal'),async()=>{
    await page.click('#trust-import-defer');
  });
  for (const [step,id] of ['A','B',null,'A'].entries()) {
    owner=id;
    await page.reload();
    await click('ชีวิตส่วนตัว');
    if (step===3) {
      await balance('123 บาท');
      break;
    }
    await balance('0 บาท');
    assert.equal(await root.getByText('A-only').count(),0);
    if (id==='A') {
      await click('+ จดรายรับ');
      await fill('ชื่อรายการ','A-only');
      await fill('จำนวนเงิน (บาท)','123');
      await click('บันทึก');
      await balance('123 บาท');
    }
  }
  assert.equal(await root.getByText('A-only').count(),1);
  await click('งานขับรถ');
  await page.click('#mode-btn-bill');
  await page.fill('#inp-bill','100');
  await page.fill('#inp-payout','1000');
  const upload=page.waitForRequest(r=>r.url().endsWith('/api/sync') && r.method()==='POST');
  await page.click('#btn-save-today');
  const request=await upload;
  assert.ok(request.postDataJSON().payload.logs.length);
  assert.doesNotMatch(payloads.join('')+request.postData(),/A-only|vroomi_life/);
});

test('blocked local write preserves form, recovery persists once, stale tab cannot overwrite',async t=>{
  const page=await launch(t);
  const {click,fill,balance,root}=lifeUI(page);
  await click('ชีวิตส่วนตัว');
  await click('+ จดรายรับ');
  await fill('ชื่อรายการ','ทดสอบ');
  await fill('จำนวนเงิน (บาท)','25');
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function (k,v) {
      if(k.startsWith('vroomi_life')) {Storage.prototype.setItem=original;throw new DOMException('quota','QuotaExceededError');}
      original.call(this,k,v);
    };
  });
  await click('บันทึก');
  await root.getByText(/ทำรายการไม่ได้/).waitFor();
  assert.equal(await root.getByLabel('จำนวนเงิน (บาท)').inputValue(),'25');
  await click('บันทึก');
  await balance('25 บาท');
  const tab=await page.context().newPage();
  await tab.goto(page.url());
  await lifeUI(tab).click('ชีวิตส่วนตัว');
  await lifeUI(tab).balance('25 บาท');
  await click('ลบ');
  await balance('0 บาท');
  await tab.locator('#view-today').waitFor();
  await lifeUI(tab).click('ชีวิตส่วนตัว');
  await lifeUI(tab).balance('0 บาท');
});

test('read-only driver profit follows corrected history without creating personal income',async t=>{
  const page=await launch(t,true,360);
  await seed(page);
  const {click,root,balance}=lifeUI(page);
  await click('ชีวิตส่วนตัว');
  await root.getByText('2,520 บาท',{exact:true}).waitFor();
  await click('เดือนก่อน');
  await root.getByText('พฤศจิกายน 2569').waitFor();
  await click('กลับเดือนนี้');
  await root.getByText('ธันวาคม 2569').waitFor();
  await click('งานขับรถ');
  await page.evaluate(()=>{
    const rows=JSON.parse(localStorage.getItem('vroomi_logs_v1'));
    rows[1].payout+=100;
    rows[1].cashFlow+=100;
    rows[1].net+=100;
    localStorage.setItem('vroomi_logs_v1',JSON.stringify(rows));
  });
  await page.reload();
  await click('ชีวิตส่วนตัว');
  await root.getByText('2,620 บาท',{exact:true}).waitFor();
  await balance('0 บาท');
  assert.equal(await page.evaluate(()=>localStorage.getItem('vroomi_life_v1:legacy')),null);
});
