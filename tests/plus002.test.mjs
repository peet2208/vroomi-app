import {withDailyDisplay} from './daily-display-fixture.mjs';
// PLUS-002 checks: exact candidate helpers, synthetic ledger only.
import {readFileSync} from 'node:fs';
async function runPlus002Tests(html,baseline){
 const results=[],test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error('missing '+a);return s.slice(i,j)};
 const api=new Function(cut(html,'// BEGIN PLUS001 FINANCE HELPERS','// END PLUS001 FINANCE HELPERS')+cut(html,'// BEGIN PLUS002 COACH HELPERS','// END PLUS002 COACH HELPERS')+';return {coachVerdict,coachAnalyze,coachTax,coachRate,coachDate,coachPeriod,coachPeriodForSave,PLUS_SHIFT_PERIODS}')();
 const shift=(date,over={})=>({isoDate:date,platform:'Grab',payout:1000,cashFlow:800,wearCost:100,extra:100,energyCost:100,mode:'bill',hours:4,km:100,...over});
 const quick=(date,amt)=>({isoDate:date,entryType:'expense',payout:0,cashFlow:-amt,wearCost:0,extra:amt,energyCost:0});
 const finance={version:1,grossSatang:130000,platformFeeSatang:25000,withholdingSatang:5000};
 const a=()=>api.coachAnalyze([shift('2026-12-01'),shift('2026-12-01',{platform:'Bolt',hours:2,km:50,payout:700,cashFlow:600,wearCost:50}),quick('2026-12-01',90),quick('2026-12-02',40)],{'2026-12-01':210,'2026-12-02':500});
 const verdict=rows=>api.coachVerdict(api.coachAnalyze(rows,{}),n=>'฿'+Math.round(n)).join(' ');
 const date='2026-12-01';
 await test('verdict uses net and ranks by hour without subtracting wear twice',()=>{
   const text=verdict([shift(date),shift(date,{platform:'Bolt',hours:2,cashFlow:600})]);
   return text.includes('กำไรสุทธิ ฿1200') && text.includes('Bolt คุ้มสุด ฿250/ชม.');
 });
 await test('verdict avoids false winners for partial hours, ties, expenses and empty periods',()=>{
   const cases=[[],[quick(date,70)],[shift(date,{hours:0}),shift(date,{platform:'Bolt'})],
     [shift(date),shift(date,{platform:'Bolt'})],[shift(date,{cashFlow:Infinity})]].map(verdict);
   return cases.every(s=>! /NaN|Infinity|คุ้มสุด/.test(s)) && cases[0].includes('ยังไม่มียอด')
     && cases[1].includes('ขาดทุนสุทธิ ฿70') && cases[2].includes('จดชั่วโมง') && cases[4].includes('ยังสรุป');
 });
 await test('no data means no numeric profit or rankings',()=>{const x=api.coachAnalyze([],{});return x.totalNet===null&&x.hourly.rate===null&&x.distance.rate===null&&x.avgDay===null&&x.bestDate===null&&x.platforms.length===0});
 await test('daily fixed and quick expenses once, expense-only day fixed not charged',()=>{const x=a();return x.totalNet===910&&x.quickOnlyNet===-40&&x.avgDay===950&&x.tax.fixed===210});
 await test('weighted overall hour and km use matched complete driving day numerator',()=>{const x=a();return x.hourly.rate===950/6&&x.distance.rate===950/150});
 await test('platform shared expenses allocated once equally per shift',()=>{const x=a();return x.platforms[0].profit===550&&x.platforms[1].profit===400&&x.platforms.reduce((s,p)=>s+p.profit,0)+x.quickOnlyNet===x.totalNet});
 await test('platform receipts, profit per shift and hour separated',()=>{const x=a(),p=x.platforms[1];return p.receipts===700&&p.avg===400&&p.perHour===200});
 await test('missing hours or km exclude entire affected day from corresponding rate',()=>{const x=api.coachAnalyze([shift('2026-12-01'),shift('2026-12-01',{hours:null,km:0}),shift('2026-12-02')],{});return x.hourly.days===1&&x.distance.days===1&&x.hourly.rate===175&&x.distance.rate===7&&x.platforms[0].perHour===null});
 await test('explicit zero and negative profit not replaced by unknown or positive',()=>{const x=api.coachAnalyze([shift('2026-12-01',{cashFlow:0,wearCost:0}),shift('2026-12-02',{cashFlow:-100,wearCost:0})],{});return x.totalNet===-100&&x.avgDay===-50&&x.bestDate.date==='2026-12-01'});
 await test('unknown monetary input suppresses totals and affected platform average',()=>{const x=api.coachAnalyze([shift('2026-12-01',{cashFlow:null})],{});return x.totalNet===null&&x.platforms[0].avg===null&&x.platforms[0].receipts===1000});
 await test('blank platform grouped without guess; malicious labels remain data',()=>{const x=api.coachAnalyze([shift('2026-12-01',{platform:''}),shift('2026-12-02',{platform:'<script>'})],{});return x.platforms[0].label==='ไม่ระบุแพลตฟอร์ม'&&x.platforms[1].label==='<script>'});
 await test('one driving day insufficient to rank best day',()=>a().bestDate===null);
 await test('best date uses actual recorded daily profit, not save time',()=>{const x=api.coachAnalyze([shift('2026-12-01',{date:'foo 23:59'}),shift('2026-12-02',{cashFlow:1200,date:'foo 00:00'})],{});return x.bestDate.date==='2026-12-02'&&x.bestDate.net===1100});
 await test('weekday requires two complete days per group and two groups',()=>{const dates=['2026-12-01','2026-12-08','2026-12-02','2026-12-09'];const x=api.coachAnalyze(dates.map((d,i)=>shift(d,{hours:i<2?2:4})),{});return x.bestWeek.day===2&&x.bestWeek.count===2&&x.bestWeek.rate===350&&api.coachAnalyze(dates.slice(0,3).map(d=>shift(d)),{}).bestWeek===null});
 await test('invalid calendar date not silently assigned to today',()=>!api.coachDate('2026-02-30')&&!api.coachDate('2026-13-01')&&api.coachAnalyze([shift('bad'),shift('2026-12-01')],{}).totalNet===null);
 await test('tax rate blank/invalid unknown; 0, 50, 60, custom 100 supported',()=>['',null,'-1','101','1e1','foo','50.123'].every(v=>api.coachRate(v)===null)&&[0,50,60,100,42.25].every(v=>api.coachRate(v)===v));
 await test('legacy payout not substituted for gross, unknown fee blocks tax comparison',()=>{const x=api.coachTax(a(),60);return !x.ready&&x.lump===null&&x.afterRecorded===null});
 await test('same-period tax scenario uses gross and recorded expenses, not WHT/wear',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusFinance:finance}),quick('2026-12-01',50)],{'2026-12-01':100});const t=api.coachTax(x,60);return t.ready&&t.recorded===600&&t.lump===780&&t.afterLump===520&&t.afterRecorded===700&&x.tax.wht===50&&x.tax.wear===100});
 await test('estimated energy separate, explicit bill counted; 50% vs custom changes only scenario',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusFinance:finance,mode:'auto'})],{});const t=api.coachTax(x,50),u=api.coachTax(x,42.5);return x.tax.estimatedEnergy===100&&t.recorded===350&&t.lump===650&&u.lump===552.5&&u.recorded===350});
 await test('partial gross or fees suppress comparison rather than total known subset',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusFinance:finance}),shift('2026-12-02',{plusFinance:{...finance,platformFeeSatang:null}})],{});return x.tax.grossKnown===2&&x.tax.feeKnown===1&&!api.coachTax(x,60).ready});
 await test('unknown WHT does not become expense or fabricated zero coverage',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusFinance:{...finance,withholdingSatang:null}})],{});return x.tax.whtKnown===0&&api.coachTax(x,60).recorded===450});
 await test('unknown energy mode nonzero and missing extra block comparison',()=>!api.coachTax(api.coachAnalyze([shift('2026-12-01',{mode:'unknown',plusFinance:finance})],{}),60).ready&&!api.coachTax(api.coachAnalyze([shift('2026-12-01',{extra:null,plusFinance:finance})],{}),60).ready);
 await test('tax scenario cannot mutate input, rate changes do not alter stored records',()=>{const logs=[shift('2026-12-01',{plusFinance:finance})],fixed={'2026-12-01':250},before=JSON.stringify([logs,fixed]);const x=api.coachAnalyze(logs,fixed);api.coachTax(x,50);api.coachTax(x,60);return JSON.stringify([logs,fixed])===before});
 await test('read-only preview flag guard and no unsafe dynamic HTML',()=>{const ui=cut(html,'// BEGIN PLUS002 COACH UI','// END PLUS002 COACH UI');return ui.includes('if(!PLUS_PREVIEW)return;')&&ui.includes('if(!workspaceActive())')&&ui.includes('p.textContent=msg')&&ui.includes('name.textContent=platform.label')&&!ui.includes('innerHTML')&&html.includes('id="plus-coach" class="hidden')});
 await test('coach opens, refreshes and updates tax from its own period',()=>
   html.includes("toolRange('plus-coach', period => renderPlusCoach(period.list))") &&
   html.includes("if (PLUS_PREVIEW && document.getElementById('plus-coach').open) refreshCoach();") &&
   html.includes('refreshCoach();\n          coachDialog.showModal();') &&
   html.includes("getElementById('plus-tax-rate').addEventListener('change', refreshCoach)") &&
   html.includes("getElementById('plus-tax-custom').addEventListener('input', refreshCoach)") &&
   !html.includes('renderPlusCoach(getHistoryPeriod().list)'));
 await test('free daily and original aggregate formulas unchanged',()=>cut(html,'      function updateTodayCalc() {','      // 9. Reset / Edit Form')===cut(baseline,'      function updateTodayCalc() {','      // 9. Reset / Edit Form')&&cut(html,'      function aggregateByDay(list) {','      // 6. Platform Chips')===cut(baseline,'      function aggregateByDay(list) {','      // 6. Platform Chips'));
 await test('tax disclaimer and no time-of-day speculation',()=>html.includes('ข้อมูลนี้ใช้แทนคำแนะนำเรื่องภาษีหรือการยืนยันสิทธิ์จากกรมสรรพากรไม่ได้')&&html.includes('ไม่ได้ดูจากเวลากดบันทึกหรือเวลาเริ่ม–จบกะ')&&html.includes('<option value="">เลือกอัตรา</option>'));
 await test('period data is optional and legacy save time never used',()=>{const x=api.coachAnalyze([shift('2026-12-01',{date:'07:00'}),shift('2026-12-02',{date:'19:00'})],{});return x.periodKnown===0&&x.bestPeriod===null&&Object.keys(api.coachPeriodForSave(null,true,'')).length===0});
 await test('explicit period preserved when preview off, can change or clear in preview',()=>api.coachPeriodForSave({plusShiftPeriod:'morning'},false,'').plusShiftPeriod==='morning'&&api.coachPeriodForSave({},true,'night').plusShiftPeriod==='night'&&!Object.hasOwn(api.coachPeriodForSave({},true,'bad'),'plusShiftPeriod'));
 await test('best period weighted by actual logged hours, at least two distinct days per group',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusShiftPeriod:'morning',hours:2}),shift('2026-12-02',{plusShiftPeriod:'morning',hours:4}),shift('2026-12-01',{plusShiftPeriod:'evening',hours:6}),shift('2026-12-02',{plusShiftPeriod:'evening',hours:4})],{});return x.periodKnown===4&&x.bestPeriod.period==='morning'&&x.bestPeriod.rate===1400/6&&x.bestPeriod.days===2});
 await test('mixed, unknown, and missing hour periods not ranked; same date repetitions do not qualify',()=>{const x=api.coachAnalyze([shift('2026-12-01',{plusShiftPeriod:'morning'}),shift('2026-12-01',{plusShiftPeriod:'morning'}),shift('2026-12-02',{plusShiftPeriod:'mixed'}),shift('2026-12-03',{plusShiftPeriod:'night',hours:null}),shift('2026-12-04',{plusShiftPeriod:'__proto__'})],{});return x.periodKnown===2&&x.bestPeriod===null&&x.periodGroups[0].days===1&&api.coachPeriod('__proto__')===null});
 await test('optional period wired to save/reset/edit and not mandatory',()=>html.includes('id="plus-shift-period"')&&html.includes("coachPeriod(record?.plusShiftPeriod)||''")&&html.includes("coachPeriodForSave(prevRec, PLUS_PREVIEW, document.getElementById('plus-shift-period').value)")&&!html.includes('id="plus-shift-period" required'));
 // Execute actual UI helper using minimal DOM fixture (not a real browser).
 function ui(enabled,active,records,rate=''){
   const nodes=new Map();
   function node(){return {children:[],className:'',textContent:'',value:'',hidden:false,classList:{add(){this.hidden=true},remove(){this.hidden=false},toggle(_,v){this.hidden=v}},appendChild(x){this.children.push(x)},replaceChildren(){this.children=[]}}}
   const doc={createElement:()=>node(),getElementById:id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}};
   if(enabled&&active)doc.getElementById('plus-tax-rate').value=rate;
   const core=cut(html,'// BEGIN PLUS002 COACH UI','// END PLUS002 COACH UI');
   new Function('document','PLUS_PREVIEW','workspaceActive','coachAnalyze','coachVerdict','coachTax','dailyFixed','dailyTax','PLUS_SHIFT_PERIODS','list',core+';renderPlusCoach(list)')(doc,enabled,()=>active,api.coachAnalyze,api.coachVerdict,api.coachTax,{},{},api.PLUS_SHIFT_PERIODS,records);
   const flatten=n=>[n.textContent,...n.children.flatMap(flatten)];
   return {nodes,flatten};
 }
 await test('actual UI helper no access when flag off; invalid workspace hides panel',()=>{const off=ui(false,true,[shift('2026-12-01')]),bad=ui(true,false,[shift('2026-12-01')]);return off.nodes.size===0&&bad.nodes.size===1&&bad.nodes.get('plus-coach').classList.hidden===true});
 await test('actual UI renders empty state without numeric fake profit',()=>{const x=ui(true,true,[]);return x.flatten(x.nodes.get('plus-coach-metrics')).filter(s=>s==='—').length===4&&x.flatten(x.nodes.get('plus-coach-insight')).some(s=>s.includes('ยังไม่มีกะ'))});
 await test('actual UI renders custom platform as plain text and tax simulation',()=>{const x=ui(true,true,[shift('2026-12-01',{platform:'<img onerror=alert(1)>',plusFinance:finance})],'60');return x.flatten(x.nodes.get('plus-coach-platforms')).some(s=>s.startsWith('<img onerror=alert(1)>'))&&x.flatten(x.nodes.get('plus-tax-result')).some(s=>s.includes('ลองหักเหมา 60% ได้ ฿780'))});
 await test('AUD-FIN-01 daily reserve once across shifts and never on expense-only dates',()=>{
   const d='2026-12-01',rows=[shift(d),shift(d),quick(d,90),quick('2026-12-02',40)];
   const base=api.coachAnalyze(rows,{[d]:210});
   const r=api.coachAnalyze(rows,{[d]:210},{[d]:10,'2026-12-02':500});
   return r.totalNet===base.totalNet-10 && r.hourly.net===base.hourly.net-10
     && r.distance.net===base.distance.net-10 && r.avgDay===base.avgDay-10
     && r.platforms[0].profit===base.platforms[0].profit-10 && r.quickOnlyNet===-40;
 });
 await test('AUD-FIN-01 daily reserve affects profit only, never cash, withholding or tax scenario',()=>{
   const d='2026-12-01', rows=[shift(d,{plusFinance:finance})], fixed={[d]:100};
   const before=api.coachAnalyze(rows,fixed), after=api.coachAnalyze(rows,fixed,{[d]:10});
   return after.totalNet===before.totalNet-10 && rows[0].cashFlow===800
     && JSON.stringify(api.coachTax(before,60))===JSON.stringify(api.coachTax(after,60))
     && after.tax.wht===50 && after.tax.fixed===100;
 });
 return results;
}
import {execFileSync} from 'node:child_process';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const baseline=execFileSync('git',['show','d78f1c61a85a349673fb118d2101caf91c58b5fd:public/index.html'],{encoding:'utf8',maxBuffer:4*1024*1024});
const results=await runPlus002Tests(html,withDailyDisplay(baseline));
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
