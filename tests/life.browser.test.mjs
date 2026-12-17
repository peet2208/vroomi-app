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
