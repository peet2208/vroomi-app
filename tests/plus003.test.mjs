// PLUS-003 synthetic helper/source/mock DOM tests. Native browser print is a separate UAT gate.
import {readFileSync} from 'node:fs';

function runPlus003Tests(html){
 const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error(a);return s.slice(i,j)};
 const api=new Function(cut(html,'// BEGIN PLUS001 FINANCE HELPERS','// END PLUS001 FINANCE HELPERS')+cut(html,'// BEGIN PLUS002 COACH HELPERS','// END PLUS002 COACH HELPERS')+cut(html,'// BEGIN PLUS003 REPORT HELPERS','// END PLUS003 REPORT HELPERS')+';return {buildPlusReport,plusReportToday,plusReportRange,plusReportSelection};')();
 const build=api.buildPlusReport,range=api.plusReportRange,select=api.plusReportSelection;
 const shift=(d,o={})=>({isoDate:d,payout:1000,cashFlow:800,wearCost:100,extra:100,energyCost:100,mode:'bill',hours:4,km:100,...o});
 const quick=d=>({isoDate:d,entryType:'expense',payout:0,cashFlow:-50,wearCost:0,extra:50,energyCost:0});
 const finance={version:1,grossSatang:130000,platformFeeSatang:25000,withholdingSatang:5000};
 const rows=[],test=(name,fn)=>{try{rows.push({name,pass:fn()===true})}catch(e){rows.push({name,pass:false,error:String(e)})}};
 const d='2026-12-01',s=()=>shift(d,{plusFinance:finance});
 test('empty unknown',()=>{const r=build([],{},'all');return r.gross.value===null&&r.net===null&&r.first===null});
 test('FIN-01 legacy shifts, satang, and quick costs keep tip totals independent of profit',()=>{
   const a=shift(d,{tip:50.25,tipItems:[20,30.25],cashFlow:850.25,plusFinance:finance});
   const r=build([a,shift(d),quick(d)],{},'all');
   return r.payout.value===2000&&r.tips.value===50.25&&r.incomeWithTips.value===2050.25
     &&r.incomeWithTips.total===2&&r.incomeWithTips.known===2&&r.net===1400.25&&r.review===0;
 });
 test('FIN-01 empty and invalid totals stay unknown',()=>{
   const empty=build([],{},'all'), bad=build([shift(d,{payout:null,tip:25})],{},'all');
   return empty.tips.value===null&&empty.incomeWithTips.value===null&&bad.incomeWithTips.known===0;
 });
 test('gross coverage',()=>{const r=build([s(),shift(d)],{},'all');return r.gross.value===1300&&r.gross.known===1&&r.gross.total===2});
 test('explicit zero',()=>{const r=build([shift(d,{plusFinance:{...finance,withholdingSatang:0}})],{},'month');return r.wht.value===0&&r.wht.known===1});
 test('fixed and quick once',()=>{const r=build([s(),s(),quick(d),quick('2026-12-02')],{[d]:200,'2026-12-02':300},'all');return r.net===1100&&r.fixed.value===200&&r.extras.value===300});
 test('energy separate',()=>{const r=build([s(),shift(d,{mode:'auto'}),shift(d,{mode:'other'})],{},'all');return r.bill.value===100&&r.estimate.value===100&&r.otherEnergy.value===100});
 test('missing expense',()=>{const r=build([shift(d,{extra:null})],{},'all');return r.extras.value===null&&r.categoryKnown===0});
 test('category allocation',()=>{const r=build([shift(d,{extraItems:[{label:'ทางด่วน',amount:40}]})],{},'all');return r.categories.reduce((n,v)=>n+v[1],0)===100&&r.categoryReview===1});
 test('category review',()=>{const r=build([shift(d,{extraItems:[{label:'ทางด่วน',amount:200}]})],{},'all');return r.categories.length===1&&r.categories[0][1]===100&&r.categoryReview===1});
 test('bad date',()=>{const r=build([s(),shift('2026-02-30')],{},'all');return r.invalid===1&&r.net===null&&r.first===d});
 test('payout not gross',()=>build([shift(d)],{},'month').gross.value===null);
 test('AUD-FIN-01 reserve uses only driving dates, zero and losses retain signs',()=>{
   const logs=[s(),s(),quick('2026-12-02')];
   const zero=build(logs,{[d]:30},'month',{[d]:0}),r=build(logs,{[d]:30},'month',{[d]:10,'2026-12-02':900});
   return r.net===1310 && r.net===zero.net-10 && r.reserve.value===10 && r.reserve.total===1
     && r.fixed.value===30 && build([s()],{},'all',{[d]:800}).net===-100
     && build([s()],{},'all',{[d]:null}).net===null;
 });
 test('WHT no double count',()=>build([s()],{},'all').net===700);
 test('negative profit',()=>build([shift(d,{cashFlow:-100})],{},'all').net===-200);
 test('no mutation',()=>{const l=[s(),quick(d)],f={[d]:200},before=JSON.stringify([l,f]);build(l,f,'all');select(l,range('6m',d));return JSON.stringify([l,f])===before});
 test('filter and actual dates',()=>{const r=build([shift('2026-12-02'),s()],{},'7 วันล่าสุด');return r.filter==='7 วันล่าสุด'&&r.first===d&&r.last==='2026-12-02'});
 test('receipt mismatch',()=>build([shift(d,{plusFinance:{...finance,grossSatang:140000}})],{},'all').review===1);
 test('unknown fixed',()=>build([s()],{[d]:null},'all').fixed.value===null);
 test('unknown version',()=>build([shift(d,{plusFinance:{...finance,version:2}})],{},'all').gross.value===null);
 test('no dynamic html',()=>!cut(html,'// BEGIN PLUS003 PRINT UI','// END PLUS003 PRINT UI').includes('innerHTML'));
 test('script syntax',()=>{
   const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
   new Function(script);
   return script.includes('(async () => {') && script.includes('plus-print-button');
 });
 test('history shows preview buttons after the summary and print opens in a separate dialog',()=>{
   const summary=html.indexOf('<!-- Period Filter + Cozy Summary Card');
   const actions=html.indexOf('id="plus-history-actions" class="hidden');
   const history=html.indexOf('<!-- History List -->');
   const coach=html.indexOf('<dialog id="plus-coach"');
   const report=html.indexOf('<dialog id="plus-print-dialog"');
   const button=html.indexOf('id="plus-print-button"');
   return summary>=0&&summary<actions&&actions<history&&history<coach&&coach<report&&report<button&&button<html.indexOf('</dialog>',report);
 });
 function fixture(enabled=true,active=true,throwPrint=false,period='all',month='',year='',records=[s()]){
  const nodes=new Map(),classes=new Set();let prints=0;
  const node=()=>({textContent:'',value:'',children:[],classList:{toggle(k,v){this.hidden=v}},appendChild(n){this.children.push(n)},replaceChildren(){this.children=[]}});
  const doc={body:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}},getElementById:id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createElement:node};
  if(enabled&&active){doc.getElementById('plus-print-period').value=period;doc.getElementById('plus-print-month').value=month;doc.getElementById('plus-print-year').value=year;}
  const win={print(){if(throwPrint)throw Error('test');prints++}};
  const fn=new Function('document','window','PLUS_PREVIEW','workspaceActive','buildPlusReport','plusReportToday','plusReportRange','plusReportSelection','logs','dailyFixed','dailyTax',cut(html,'// BEGIN PLUS003 PRINT UI','// END PLUS003 PRINT UI')+';return {printPlusReport,clearPlusReport,renderPlusReportPeriod};')(doc,win,enabled,()=>active,build,()=> '2026-12-11',range,select,records,{},{});
  fn.printPlusReport();return {nodes,classes,prints,fn};
 }
 const flatten=n=>[n.textContent,...n.children.flatMap(flatten)];
 test('preview off no access',()=>{const x=fixture(false);return x.nodes.size===0&&x.prints===0});
 test('inactive workspace no access',()=>fixture(true,false).nodes.size===0);
 test('print actual helper and cleanup',()=>{const x=fixture();if(x.prints!==1||!x.classes.has('vroomi-plus-print')||!x.nodes.get('plus-print-sheet').children.length)return false;x.fn.clearPlusReport();return x.nodes.get('plus-print-sheet').children.length===0&&!x.classes.size});
 test('print failure cleanup',()=>{const x=fixture(true,true,true);return x.nodes.get('plus-print-sheet').children.length===0&&!x.classes.size&&x.nodes.get('plus-print-status').textContent.includes('ไม่ได้')});
 test('A4 named page and no forced workspace visibility',()=>html.includes('@page vroomiReport{size:A4 portrait')&&html.includes('page:vroomiReport;display:block')&&!html.includes('color:#111!important;visibility:visible!important'));
 test('Bangkok day rollover',()=>api.plusReportToday(new Date('2026-12-10T17:00:00Z'))==='2026-12-11');
 test('seven inclusive days excludes future',()=>{const r=range('7d','2026-01-03');return r.start==='2025-12-28'&&r.end==='2026-01-03'});
 test('current month to today',()=>{const r=range('month','2026-12-11');return r.start==='2026-12-01'&&r.end==='2026-12-11'});
 test('historical leap February',()=>{const r=range('month','2026-12-11','2024-02');return r.start==='2024-02-01'&&r.end==='2024-02-29'});
 test('future and malformed month rejected',()=>['2027-01','2026-13','2026-2','bad'].every(m=>range('month','2026-12-11',m)===null));
 test('six calendar months including current across year',()=>{const r=range('6m','2026-03-15');return r.start==='2025-10-01'&&r.end==='2026-03-15'});
 test('twelve calendar months including current',()=>{const r=range('12m','2026-12-11');return r.start==='2026-01-01'&&r.end==='2026-12-11'});
 test('past calendar year full Jan to Dec',()=>{const r=range('year','2026-12-11','','2025');return r.start==='2025-01-01'&&r.end==='2025-12-31'});
 test('current year to date; future or malformed rejected',()=>{const r=range('year','2026-12-11');return r.start==='2026-01-01'&&r.end==='2026-12-11'&&range('year','2026-12-11','','2027')===null&&range('year','2026-12-11','','69')===null});
 test('all includes invalid records with explicit coverage',()=>{const a=[s(),shift('bad')],r=select(a,range('all',d));return r.records.length===2&&r.unassigned===0&&r.records!==a});
 test('bounded selection includes both endpoints excludes future and invalid',()=>{const a=['2026-07-01','2026-06-30','2026-12-11','2026-12-12','bad'].map(x=>shift(x)),r=select(a,range('6m','2026-12-11'));return r.records.map(x=>x.isoDate).join(',')==='2026-07-01,2026-12-11'&&r.unassigned===1});
 test('fixed costs restricted to selected driving dates',()=>{const a=[s(),shift('2026-06-30')],r=select(a,range('6m','2026-12-11'));return build(r.records,{[d]:100,'2026-06-30':500},'6m').fixed.value===100});
 test('actual print uses independent six-month range and warns on bad dates',()=>{const x=fixture(true,true,false,'6m','','',[s(),shift('2026-06-30'),shift('bad')]),t=flatten(x.nodes.get('plus-print-sheet')).join(' ');return x.prints===1&&t.includes('1 ก.ค. 2569 – 11 ธ.ค. 2569')&&t.includes('วันที่สร้างรายงาน: 11 ธ.ค. 2569')&&t.includes('1 รายการในสมุดที่ใส่วันที่ไม่ถูก')&&t.includes('1 รายการ · 1 กะ')&&t.includes('ไม่ใช่เอกสารรับรองจากธนาคารหรือกรมสรรพากร')&&t.includes('ไม่ได้คิดภาษีที่ต้องจ่าย')});
 test('invalid month does not print',()=>{const x=fixture(true,true,false,'month','2027-01');return x.prints===0&&!x.classes.size&&x.nodes.get('plus-print-status').textContent.includes('ใช้เดือนหรือปีในอนาคตไม่ได้')});
 test('period selector changes field visibility only',()=>{const x=fixture();x.nodes.get('plus-print-period').value='year';x.fn.renderPlusReportPeriod();return x.nodes.get('plus-print-month-wrap').classList.hidden===true&&x.nodes.get('plus-print-year-wrap').classList.hidden===false});
 test('new controls separate from free history filters',()=>html.includes('id="plus-print-period"')&&html.includes("document.getElementById('plus-print-period').addEventListener('change',renderPlusReportPeriod)")&&!cut(html,'// BEGIN PLUS003 PRINT UI','// END PLUS003 PRINT UI').includes('historyFilter'));
 return rows;
}

const results=runPlus003Tests(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
