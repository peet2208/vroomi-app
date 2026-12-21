// Local, synthetic profiles only. No Worker, outbound proxy or service-worker cache.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';

// Use the existing locked Wrangler toolchain. One immutable in-memory build per preview process.
let compiled;
function bundle() {
  return compiled ??= (async()=>{
    const result=await build({entryPoints:[fileURLToPath(new URL('./life-preview-ui.js', import.meta.url))],
      bundle:true,format:'esm',write:false,minify:true,charset:'utf8'});
    const css=await transform(await asset('vroomi-life.css'),{loader:'css',minify:true});
    return {js:result.outputFiles[0].contents,css:css.code};
  })();
}

const asset = name => readFile(new URL('../public/' + name, import.meta.url));
const digest = bytes => 'sha256-' + createHash('sha256').update(bytes).digest('base64');

export async function previewHTML(enabled = false) {
  const html = (await asset('index.html')).toString();
  if (!enabled) return html;
  // Expose only live read functions after the driver's private workspace has booted.
  const {js} = await bundle();
  const bridge = `
      if (location.hostname === '127.0.0.1' && workspaceActive() && bootIdentity &&
          (ownerMatches(bootIdentity, scope) || (!bootIdentity.loggedIn && ['guest','legacy'].includes(scope)))) {
        const root=document.createElement('section'), open=document.createElement('button');
        root.id='vroomi-life';
        open.className='pill-tab';
        open.textContent='ชีวิตส่วนตัว';
        root.append(open);
        document.querySelector('body > div').before(root);
        open.onclick=()=>{
          if (!workspaceActive() || open.disabled) return;
          open.disabled=true;
          const module=document.createElement('script'), style=document.createElement('link');
          style.rel='stylesheet';
          style.href='/vroomi-life.css';
          module.type='module';
          module.src='/vroomi-life.js';
          module.integrity = '${digest(js)}';
          module.onerror=()=>{open.disabled=false};
          module.onload=()=>{
            if (!workspaceActive()) return;
            window.dispatchEvent(new CustomEvent('vroomi-life-preview',{detail:{
              root, scope, active:workspaceActive,
              read:()=>{
                if (!workspaceActive()) throw Error();
                return {lifeGoal:{...config.lifeGoal},
                  days:Object.values(aggregateByDay(logs)).map(({isoDate,netProfit})=>({isoDate,netProfit}))};
              },
              planner:()=>{if (workspaceActive()) {switchTab('tools');well('life-goal').open=true;well('life-goal').scrollIntoView()}}
            }}));
          };
          document.head.append(style,module);
        };
      }`;
  const body = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const end = '\n    })();\n  ';
  if (!body?.endsWith(end) || !html.includes("'" + digest(body) + "'")) throw Error('Check driver bootstrap and CSP');
  const next = body.slice(0, -end.length) + bridge.replace(/^ +/gm,'') + end;
  return html.replace(/<!-- Cloudflare Web Analytics -->[^\n]*/, '')
    .replace(body, () => next)
    .replace("'" + digest(body) + "'", "'" + digest(next) + "' '" + digest(js) + "'");
}

const mime = { css:'text/css', js:'text/javascript', webp:'image/webp', png:'image/png',
  jpg:'image/jpeg', woff2:'font/woff2', json:'application/json' };
export function previewServer(enabled = false) {
  return createServer(async (req, res) => {
    const send = (code, data, type = 'text/plain') => {
      res.writeHead(code, {'Content-Type':type, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; form-action 'none'"});
      res.end(data);
    };
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort || req.method !== 'GET') return send(403, '');
    try {
      const path = new URL(req.url, 'http://127.0.0.1').pathname;
      if (path === '/' || path === '/index.html') return send(200, await previewHTML(enabled), 'text/html; charset=utf-8');
      if (path === '/api/me') return send(200, '{"configured":false,"loggedIn":false}', mime.json);
      if (path === '/sw.js') return send(200, '// No offline cache in local preview', mime.js);
      if (path === '/ev-charge-calc.js') return send(200, await asset('ev-charge-calc.js'), mime.js);
      if (path === '/vroomi-life.js' && enabled) return send(200, (await bundle()).js, mime.js);
      if (path === '/vroomi-life.css') return enabled ? send(200,(await bundle()).css,mime.css) : send(404,'');
      const type = mime[path.split('.').pop()];
      if (!type || type === mime.js || !/^\/[\w./-]+$/.test(path) || path.includes('..')) return send(404, '');
      return send(200, await asset(path.slice(1)), type);
    } catch { return send(404, 'Local fixture unavailable'); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const enabled = process.env.VROOMI_LIFE_ENABLED === '1';
  previewServer(enabled).listen(3181, '127.0.0.1', () =>
    console.log('http://127.0.0.1:3181/ · Life ' + (enabled ? 'ON' : 'OFF') + ' · synthetic data only'));
}
