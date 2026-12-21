import worker from './worker.js';
import { LIFE_JS, LIFE_JS_SRI, LIFE_CSS } from './staging-life-bundle.js';

async function sha256Base64(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let bin = '';
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return 'sha256-' + btoa(bin);
}

async function injectLifeStagingPreview(html) {
  const bridge = `
if(location.hostname==='vroomi-app-staging.peet2208.workers.dev'&&workspaceActive()&&bootIdentity&&(ownerMatches(bootIdentity,scope)||(!bootIdentity.loggedIn&&['guest','legacy'].includes(scope)))){
const D=document,G=id=>D.getElementById(id),E=t=>D.createElement(t),nav=D.querySelector('header nav'),root=E('section'),tab=E('button'),ts=['today','history','tools'];
root.id='vroomi-life';root.className='life hidden flex-1 flex flex-col gap-3';root.setAttribute('aria-label','ชีวิตส่วนตัว');
tab.id='tab-btn-life';tab.type='button';tab.className='pill-tab px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold cursor-pointer';tab.textContent='🌱 ชีวิต';
if(nav&&G('view-tools')){nav.append(tab);nav.style.flexBasis='100%';for(const b of nav.children)Object.assign(b.style,{flex:'1 1 0',paddingInline:'.25rem',minWidth:'0',whiteSpace:'nowrap'});G('view-tools').after(root)}
let ld,lv;for(const k of ts)G('tab-btn-'+k)?.addEventListener('click',()=>lv?.());
tab.onclick=()=>{
if(!workspaceActive()||tab.disabled)return;
if(ld)return dispatchEvent(new CustomEvent('vroomi-life-open'));
tab.disabled=1;const module=E('script'),s=E('link');s.rel='stylesheet';s.href='/vroomi-life-preview.css';module.type='module';module.src='/vroomi-life-preview.js';
module.integrity = '${LIFE_JS_SRI}';
module.onerror=()=>{tab.disabled=0};
module.onload=()=>{tab.disabled=0;if(!workspaceActive())return;ld=1;dispatchEvent(new CustomEvent('vroomi-life-preview',{detail:{
root,tab,scope,active:workspaceActive,onLeave:f=>{lv=f},
read:()=>{if(!workspaceActive())throw Error();return{lifeGoal:{...config.lifeGoal},plus:!!PLUS_PREVIEW,days:Object.values(aggregateByDay(logs)).map(({isoDate,netProfit})=>({isoDate,netProfit}))}},
hideDriver:()=>{for(const k of ts){G('tab-btn-'+k)?.classList.remove('active');G('view-'+k)?.classList.add('hidden')}},
leave:()=>{workspaceActive()&&switchTab('today')},
openPlus:()=>{if(!workspaceActive())return;const m=G('trial-menu');m&&!m.hidden?m.click():showToast('Vroomi Plus ฿249/ปี · ติดต่อ LINE OA Vroomi')},
planner:()=>{if(workspaceActive()){switchTab('tools');well('life-goal').open=1;well('life-goal').scrollIntoView()}}
}}))};D.head.append(s,module);
}}`;
  const body = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const end = '\n    })();\n  ';
  if (!body || !body.endsWith(end)) return html;
  const oldHash = "'" + (await sha256Base64(body)) + "'";
  if (!html.includes(oldHash)) return html;
  const next = body.slice(0, -end.length) + bridge + end;
  const nextHash = "'" + (await sha256Base64(next)) + "'";
  return html
    .replace(body, () => next)
    .replace(oldHash, nextHash + " '" + LIFE_JS_SRI + "'");
}

function stagingAssetHeaders(contentType) {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Robots-Tag': 'noindex, nofollow'
  };
}

export default {
  scheduled: worker.scheduled,
  async fetch(request, env, ctx) {
    if (env?.APP_ENV === 'staging' && request.method === 'GET') {
      const url = new URL(request.url);
      if (url.pathname === '/vroomi-life-preview.js') {
        return new Response(LIFE_JS, { status: 200, headers: stagingAssetHeaders('text/javascript; charset=utf-8') });
      }
      if (url.pathname === '/vroomi-life-preview.css') {
        return new Response(LIFE_CSS, { status: 200, headers: stagingAssetHeaders('text/css; charset=utf-8') });
      }
      const lifeOn = String(env.LIFE_PREVIEW_ENABLED || '') === '1' || url.searchParams.get('life') === 'preview';
      if (lifeOn && (url.pathname === '/' || url.pathname === '/index.html')) {
        const baseRes = await worker.fetch(request, env, ctx);
        const ct = baseRes.headers.get('Content-Type') || '';
        if (baseRes.ok && ct.includes('text/html')) {
          const patched = await injectLifeStagingPreview(await baseRes.text());
          const headers = new Headers(baseRes.headers);
          headers.set('Cache-Control', 'no-store');
          headers.set('X-Vroomi-Life-Preview', '1');
          headers.delete('Content-Length');
          headers.delete('ETag');
          return new Response(patched, { status: baseRes.status, headers });
        }
        return baseRes;
      }
    }
    return worker.fetch(request, env, ctx);
  }
};

// Minimal Staging-only Durable Object class export retained solely to satisfy
// existing Staging `trial-v1` migration without Cloudflare Error 10064.
// Runtime trial & Plus entitlements use D1 (`plus_entitlements`) exclusively.
// Production (`wrangler.toml` default) uses `src/worker.js` with zero DO bindings.
export class TrialLedger {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch() {
    return Response.json({ ok: false, error: 'deprecated_use_d1' }, { status: 410 });
  }
}
