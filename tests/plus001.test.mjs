import {withDailyDisplay} from './daily-display-fixture.mjs';
// PLUS-001: tests of exact financial helpers and integration anchors; no real user data.
import {readFileSync} from 'node:fs';
async function runPlus001Tests(html,baseline){
  const results=[];
  const test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
  const extract=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error('missing anchor '+a);return s.slice(i,j)};
  const api=new Function('URLSearchParams',extract(html,'// BEGIN PLUS001 FINANCE HELPERS','// END PLUS001 FINANCE HELPERS')+';return {plusPreviewEnabled,parseOptionalSatang,buildPlusFinance,readPlusFinance,plusReconciliation,plusExpenseCategory,plusExpenseBreakdown,plusExpenseItem,plusFinanceForSave}')(URLSearchParams);
  const blank={gross:'',fee:'',wht:''},full={gross:'1500.00',fee:'300',wht:'30'};
  const rec={id:1,payout:1170,energyCost:250,extra:100,wearCost:50,cashFlow:820,net:770,extraItems:[{label:'ทางด่วน',amount:60},{label:'ค่าจอด',amount:40}]};
  await test('feature flag defaults OFF and only explicit preview activates',()=>!api.plusPreviewEnabled('')&&!api.plusPreviewEnabled('?plus=true')&&api.plusPreviewEnabled('?plus=preview'));
  await test('legacy blank fields create no extension',()=>api.buildPlusFinance(blank)===null&&Object.keys(api.plusFinanceForSave(null,true,blank)).length===0);
  await test('empty differs from known zero',()=>api.parseOptionalSatang('')===null&&api.parseOptionalSatang('  ')===null&&api.parseOptionalSatang('0')===0&&api.parseOptionalSatang('0.00')===0);
  await test('exact satang conversion',()=>api.parseOptionalSatang('0.29')===29&&api.parseOptionalSatang('1500.01')===150001&&api.parseOptionalSatang('12.3')===1230);
  await test('reject invalid, negative, exponent, precision and out-of-range values',()=>['-1','1e3','1,000','1.234','Infinity','NaN','10000000000','1.','+5'].every(x=>{try{api.parseOptionalSatang(x);return false}catch{return true}}));
  await test('partial data keeps null rather than fabricating missing values',()=>{const f=api.buildPlusFinance({gross:'1500',fee:'',wht:'0'});return f.grossSatang===150000&&f.platformFeeSatang===null&&f.withholdingSatang===0});
  await test('legacy payout never inferred as gross and WHT remains unknown',()=>api.readPlusFinance(rec)===null&&api.plusReconciliation(rec).status==='incomplete');
  await test('matched amounts do not change payout or existing profit',()=>{const r={...rec,...api.plusFinanceForSave(null,true,full)},before=JSON.stringify(r);return api.plusReconciliation(r).status==='matched'&&r.payout===1170&&r.cashFlow===820&&r.net===770&&JSON.stringify(r)===before});
  await test('mismatch flagged, not silently adjusted',()=>{const r={...rec,payout:1200,...api.plusFinanceForSave(null,true,full)};return api.plusReconciliation(r).status==='review'&&api.plusReconciliation(r).differenceSatang===-3000&&r.payout===1200});
  await test('withholding unknown prevents reconciliation, zero explicit works',()=>api.plusReconciliation({...rec,plusFinance:api.buildPlusFinance({gross:'1470',fee:'300',wht:''})}).status==='incomplete'&&api.plusReconciliation({...rec,plusFinance:api.buildPlusFinance({gross:'1470',fee:'300',wht:'0'})}).status==='matched');
  await test('flag OFF ordinary edit preserves exact prior detail',()=>{const f=api.buildPlusFinance(full),old={...rec,plusFinance:f};return api.plusFinanceForSave(old,false,blank).plusFinance===f});
  await test('edit and intentional clear allowed only in preview',()=>{const old={...rec,plusFinance:api.buildPlusFinance(full)};return api.plusFinanceForSave(old,true,{...full,fee:'301'}).plusFinance.platformFeeSatang===30100&&!Object.hasOwn(api.plusFinanceForSave(old,true,blank),'plusFinance')});
  await test('future extension version preserved, not guessed',()=>{const f={version:99,value:'future'};return api.readPlusFinance({plusFinance:f})===null&&api.plusFinanceForSave({plusFinance:f},true,blank).plusFinance===f});
  await test('malformed imported detail cannot be treated as known',()=>{const f=api.readPlusFinance({plusFinance:{version:1,grossSatang:'150000',platformFeeSatang:-1,withholdingSatang:NaN}});return f.grossSatang===null&&f.platformFeeSatang===null&&f.withholdingSatang===null});
  await test('exact known expense categories and unknown label',()=>api.plusExpenseCategory('ค่าทางด่วน')==='toll'&&api.plusExpenseCategory('ค่าผ่อนรถ')==='vehicle_installment'&&api.plusExpenseCategory('ค่าประกันรถ')==='vehicle_insurance'&&api.plusExpenseCategory('อาหาร')==='personal_or_mixed'&&api.plusExpenseCategory('unknown')==='uncategorized'&&api.plusExpenseCategory('__proto__')==='uncategorized');
  await test('explicit category overrides label, invalid code falls back',()=>api.plusExpenseCategory('ค่าจอด','maintenance')==='maintenance'&&api.plusExpenseCategory('ค่าจอด','__proto__')==='parking');
  await test('expense item preserves optional category without altering money',()=>{const x=api.plusExpenseItem({label:' ซ่อมรถ ',amount:'10.25',categoryCode:'maintenance'});return x.label==='ซ่อมรถ'&&x.amount===10.25&&x.categoryCode==='maintenance'&&JSON.stringify(api.plusExpenseItem({label:'ทางด่วน',amount:'5'}))===JSON.stringify({label:'ทางด่วน',amount:5})});
  await test('expense breakdown sums to existing extra, not payout or daily costs',()=>{const b=api.plusExpenseBreakdown(rec);return b.status==='complete'&&b.items.reduce((n,x)=>n+x.amountSatang,0)===10000&&b.items[0].category==='toll'});
  await test('legacy total without items is retained as uncategorized',()=>{const b=api.plusExpenseBreakdown({extra:100});return b.status==='partial'&&b.items.length===1&&b.items[0].amountSatang===10000&&b.items[0].category==='uncategorized'});
  await test('inconsistent items never inflate total',()=>{const b=api.plusExpenseBreakdown({extra:10,extraItems:[{label:'ค่าจอด',amount:20}]});return b.status==='review'&&b.items[0].amountSatang===1000});
  await test('unknown/invalid expense not made zero',()=>api.plusExpenseBreakdown({}).status==='unknown'&&api.plusExpenseBreakdown({extra:null}).status==='unknown'&&api.plusExpenseBreakdown({extra:-1}).status==='unknown');
  await test('quick expense can be classified with no income detail',()=>{const r={entryType:'expense',payout:0,extra:45,extraItems:[{label:'ค่าจอด',amount:45}]};return api.plusExpenseBreakdown(r).items[0].category==='parking'&&api.readPlusFinance(r)===null});
  await test('JSON serialization roundtrips mixed legacy/new records and optional code',()=>{const r={...rec,...api.plusFinanceForSave(null,true,full),extraItems:[{label:'x',amount:100,categoryCode:'maintenance'}]};const logs=JSON.parse(JSON.stringify({logs:[rec,r],dailyFixed:{'2026-12-10':500}}));return logs.logs[0].plusFinance===undefined&&logs.logs[1].plusFinance.grossSatang===150000&&logs.logs[1].extraItems[0].categoryCode==='maintenance'&&logs.dailyFixed['2026-12-10']===500});
  await test('migration and profit formula unchanged from baseline',()=>extract(html,'      function migrateExistingData() {','      migrateExistingData();')===extract(baseline,'      function migrateExistingData() {','      migrateExistingData();')&&extract(html,'      function updateTodayCalc() {','      // 9. Reset / Edit Form')===extract(baseline,'      function updateTodayCalc() {','      // 9. Reset / Edit Form'));
  await test('legacy CSV exact contract unchanged',()=>extract(html,"      document.getElementById('btn-export-csv').addEventListener", "      document.getElementById('btn-backup-json').addEventListener")===extract(baseline,"      document.getElementById('btn-export-csv').addEventListener", "      document.getElementById('btn-backup-json').addEventListener"));
  await test('V2.5.2 quick save, backup merge and sync data contract are preserved',()=>{
    const prior=extract(baseline,'      function restoreBackup(backup) {',"      document.getElementById('inp-restore-json').addEventListener");
    const restore=extract(html,'      function restoreBackup(backup) {',"      document.getElementById('inp-restore-json').addEventListener");
    const payload=extract(html,'      function getFullSyncPayload() {','      const jsonCopy');
    return extract(html,'      function saveQuickExpense() {','      // 7. Vehicle & Settings UI')===extract(baseline,'      function saveQuickExpense() {','      // 7. Vehicle & Settings UI')
      .replace('writeJSON(LOG_KEY, logs);','if (!writeJSON(LOG_KEY, logs, false)) { logs.splice(logs.indexOf(record), 1); return; }')
      .replace('formatThaiDate(isoDate);','formatThaiDate(isoDate, false);')
      .replace('        showToast(`⚡ บันทึก', '        updateQuickExpFuelWarning();\n        showToast(`⚡ บันทึก')
      && restore.replace('        if (!workspaceActive()) return;\n','')===prior
      && payload.replace('pruneDeletedIds(appMeta.deletedIds)','appMeta.deletedIds')===extract(baseline,'      function getFullSyncPayload() {','      const jsonCopy');
  });
  await test('collapsed optional details and save validation integrated before daily fixed snapshot',()=>{
    const save=extract(html,'      function executeSaveTodayShift() {','        dailyFixed = nextFixed;');
    const validation=save.indexOf('plusExtension = plusFinanceForSave(prevRec, PLUS_PREVIEW, plusFormValues());');
    return html.includes('<details id="plus-finance-panel" class="hidden')&&!html.includes('<details id="plus-finance-panel" open')
      &&html.includes("plusPanel.classList.toggle('hidden',!PLUS_PREVIEW)")&&validation>=0&&validation<save.indexOf('const nextFixed')
      &&save.includes('...plusExtension')&&html.includes('resetPlusForm(rec);')&&html.includes('resetPlusForm();');
  });
  await test('category selection optional, edit preserves code and normal save uses helper',()=>html.includes("if (PLUS_PREVIEW) {\n            const select = document.createElement('select')")&&html.includes("setAttribute('aria-label', 'หมวดค่าใช้จ่าย (ไม่บังคับ)')")&&html.includes("{categoryCode:x.categoryCode}")&&html.includes('.map(plusExpenseItem);'));
  return results;
}
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
// Keep the exact V2.5.2 Stage 1 contract with the explicit short-date and WP2 display changes.
import {execFileSync} from 'node:child_process';
const baseline=execFileSync('git',['show','d78f1c61a85a349673fb118d2101caf91c58b5fd:public/index.html'],{encoding:'utf8',maxBuffer:4*1024*1024})
  .replace('normalized.shortDate = formatThaiDate(iso);','normalized.shortDate = formatThaiDate(iso, false);')
  .replace('const shortDate = formatThaiDate(isoDate);','const shortDate = formatThaiDate(isoDate, false);');
const results=await runPlus001Tests(html,withDailyDisplay(baseline));
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
