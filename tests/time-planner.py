"""Run with Python + Playwright and Chromium. Isolated production panel, synthetic logs."""
import os
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

html = (Path(__file__).resolve().parents[1] / 'public/index.html').read_text()


def section(start, stop):
    i = html.index(start)
    return html[i:html.index(stop, i)]


styles = ''.join(re.findall(r'<style[^>]*>.*?</style>', html, re.S))
panel = section('<div id="viz-time-panel"', '\n        </div>\n      </div>')
script = """
const config = {}, todayISO = () => '2026-12-19';
const getMascotSVG = () => '', formatHoursThai = String, formatThaiDateRange = String;
let logs = [];
const dailyFixed = {'2026-12-19':400}, dailyTax = {'2026-12-19':20};
"""
for name in ['addCalendarDays', 'isQuickExpenseRec', 'cardPlatforms', 'escapeHtml', 'getGoalForDate']:
    script += section('function ' + name + '(', '\n      }') + '\n}\n'
script += section('let avgHourlyRateForPlanner', 'function switchVizV14')
script += section('function timedRunProfits', '// Silky Continuous-Gravity')

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page()
    page.route('**/*', lambda route: route.abort())
    page.set_content(styles + '<main style="padding:0 24px">' + panel + '</main>')
    page.add_script_tag(content=script)
    page.evaluate("""() => {
      const el = id => document.getElementById(id);
      el('viz-time-panel').classList.remove('hidden');
      const check = (ok, message) => { if (!ok) throw Error(message); };
      const row = (offset, hours, cashFlow, rest={}) =>
        ({isoDate:addCalendarDays(todayISO(),offset),hours,cashFlow,platform:'Bolt',...rest});
      const render = (all, selected=all) => {logs=all; renderTimeInsights(selected,{});};
      const badge = el('time-rate-badge'), result=el('v-plan-res-hrs'), sub=el('v-plan-res-sub');
      const short = row(0,1,100,{wearCost:12});
      const accidental = row(0,0.49,999,{platform:'Grab'});
      render([accidental]);
      check(badge.textContent.includes('ประมาณ ฿180') && !el('time-plat-grid').children.length &&
        el('time-day-bars').textContent.includes('30 นาที'), 'only short shifts');
      render([accidental,row(0,0.5,50)]);
      check([badge,el('time-day-bars'),el('time-plat-grid')].every(e=>e.textContent.includes('฿100/ชม.'))
        && !el('time-plat-grid').textContent.includes('Grab'),'30 minute cutoff');
      render([short]);
      check(badge.textContent.includes('฿88/ชม.') && el('time-plat-grid').textContent.includes('฿88/ชม.'),'short');
      render([short,row(-29,3,312),row(-30,1,999),row(1,1,999),row(-1,0,999)],[]);
      check(badge.textContent.includes('฿100/ชม.'),'30 days weighted independently of selection');
      render([]);
      check(badge.textContent.includes('ประมาณ ฿180'),'empty');
      for (const n of [0,-20]) {
        render([row(0,1,n)]);
        check(result.dataset.level==='blocked' && !badge.textContent.includes('ประมาณ'),'nonpositive');
      }
      render([row(0,1,37)]);
      check(result.textContent==='เกิน 24 ชม./วัน' && sub.textContent.includes('เพิ่มวันวิ่ง'),'impossible');
      render([row(0,1,100)]);
      const input = (id,v) => { el(id).value=v; el(id).dispatchEvent(new Event('input')); };
      input('v-plan-off',10);
      for (const [target,level] of [[24000,'normal'],[25000,'heavy'],[48000,'heavy'],[49000,'blocked'],[20000,'normal']]) {
        input('v-plan-target',target);
        check(result.dataset.level===level && sub.textContent.includes('สุขภาพ')===(level==='heavy'),String(target));
        check(!result.textContent.startsWith('วิ่งวันละ') || parseFloat(result.textContent.split(' ')[1])<=24,'hours');
      }
      render([row(0,1,120),row(0,3,240,{platform:'Grab'}),row(0,null,-40,{entryType:'expense'})]);
      check(badge.textContent.includes('฿80/') && ['฿110/','฿70/'].every(t=>el('time-plat-grid').textContent.includes(t)),'expenses once');
      const mix = ['Grab','Bolt'].map(platform=>({platform}));
      window.fixture = () => render([row(0,1,90,{tripItems:mix}),row(0,1,100,{tripItems:[...mix].reverse()}),
        row(-1,1,-312),row(-2,1,0)]);
      fixture();
      const bars = [...el('time-day-bars').querySelectorAll('[style]')];
      check(bars.map(b=>b.style.width).join()==='100%,0%,25%' && bars[2].style.background==='rgb(235, 122, 107)','bars '+bars.map(b=>b.style.cssText));
      check(el('time-plat-grid').textContent.includes('Bolt + Grab') && el('time-plat-grid').textContent.includes('฿95/'),'combined');
      check(el('time-plat-note').textContent==='รวมเฉพาะกะที่ขับตั้งแต่ 30 นาที • คำนวณจากกำไรการวิ่งก่อนหักค่างวดรถ','copy');
      window.setRate = n => render([row(0,1,n,{tripItems:mix})]);
    }""")
    print('Planner and chart assertions passed')
    for width in [320,360,375,382,390,430]:
        page.set_viewport_size({'width':width,'height':920})
        for theme in ['', 'dark-mode', 'dark-mode eye-shield-on']:
            for scale in [100,110,118]:
                errors = page.evaluate("""([theme,scale])=>{
                  document.body.className=theme;
                  document.documentElement.style.fontSize=scale+'%';
                  const errors=[];
                  for (const rate of [70,37,100]) {
                    setRate(rate);
                    for(const e of document.querySelectorAll('#viz-time-panel,#viz-time-panel *'))
                      if (e.clientWidth && e.scrollWidth>e.clientWidth+1) errors.push(e.id||e.className);
                  }
                  return errors;
                }""",[theme,scale])
                assert not errors,(width,theme,scale,errors)
    print('54 layouts passed across 3 planner states')
    browser.close()
