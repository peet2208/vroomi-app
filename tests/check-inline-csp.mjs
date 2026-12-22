import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';

const file = new URL('../public/index.html', import.meta.url);
const original = readFileSync(file, 'utf8');
// Pin lazy-loaded Life app bundle bytes in both SRI and CSP before hashing inline scripts.
const lifeApp = readFileSync(new URL('../public/vroomi-life-app.js', import.meta.url));
const lifeIntegrity = 'sha256-' + createHash('sha256').update(lifeApp).digest('base64');
const lifeTag = /(module\.src\s*=\s*'\/vroomi-life-app\.js';[\s\S]*?module\.integrity\s*=\s*')[^']*(')/;
assert.ok(lifeTag.test(original));
let withLifeSri = original.replace(lifeTag, `$1${lifeIntegrity}$2`);

// Both seasonal files are loaded on demand. Only the pinned script may execute.
const seasonalHash = ext => 'sha256-' + createHash('sha256')
  .update(readFileSync(new URL('../public/ny2570.' + ext, import.meta.url))).digest('base64');
const cardTag = /(card\.src = '\/ny2570\.js';\s*card\.integrity = ')[^']*(')/;
const themeTag = /(theme\.href = '\/ny2570\.css';\s*theme\.integrity = ')[^']*(')/;
assert.ok(cardTag.test(withLifeSri) && themeTag.test(withLifeSri));
const cardIntegrity = seasonalHash('js');
withLifeSri = withLifeSri.replace(cardTag, `$1${cardIntegrity}$2`).replace(themeTag, `$1${seasonalHash('css')}$2`);

const inline = [...withLifeSri.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1]).filter((body) => body.trim());
assert.equal(inline.length, 2);
const hashes = inline.map((body, i) => {
  new Script(body, { filename: `public/index.html [inline ${i + 1}]` });
  return "'sha256-" + createHash('sha256').update(body).digest('base64') + "'";
});
const csp = /(<meta http-equiv="Content-Security-Policy" content="script-src [^;"]+)(;[^"]*">)/;
assert.ok(csp.test(withLifeSri));
// Pin the calculator bytes in both SRI and CSP without allowing arbitrary same-origin scripts.
const calculator = readFileSync(new URL('../public/ev-charge-calc.js', import.meta.url));
const integrity = 'sha256-' + createHash('sha256').update(calculator).digest('base64');
const tag = /(<script type="module" src="\/ev-charge-calc\.js" integrity=")[^"]*("><\/script>)/;
assert.ok(tag.test(withLifeSri));
hashes.push("'" + cardIntegrity + "'", "'" + integrity + "'", "'" + lifeIntegrity + "'");
const updated = withLifeSri.replace(tag, `$1${integrity}$2`)
  .replace(csp, `<meta http-equiv="Content-Security-Policy" content="script-src ${hashes.join(' ')} https://static.cloudflareinsights.com$2`);
if (process.argv.includes('--write')) writeFileSync(file, updated, 'utf8');
else assert.equal(original, updated, 'Run this checker with --write after a deliberate edit to inline JavaScript.');
console.log('Inline scripts parse and CSP hashes match.');
