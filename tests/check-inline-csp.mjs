import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';

const file = new URL('../public/index.html', import.meta.url);
const original = readFileSync(file, 'utf8');
const inline = [...original.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1]).filter((body) => body.trim());
assert.equal(inline.length, 2);
const hashes = inline.map((body, i) => {
  new Script(body, { filename: `public/index.html [inline ${i + 1}]` });
  return "'sha256-" + createHash('sha256').update(body).digest('base64') + "'";
});
const csp = /(<meta http-equiv="Content-Security-Policy" content="script-src [^;"]+)(;[^"]*">)/;
assert.ok(csp.test(original));
const updated = original.replace(csp, `<meta http-equiv="Content-Security-Policy" content="script-src ${hashes.join(' ')} https://static.cloudflareinsights.com$2`);
if (process.argv.includes('--write')) writeFileSync(file, updated, 'utf8');
else assert.equal(original, updated, 'Run this checker with --write after a deliberate edit to inline JavaScript.');
console.log('Inline scripts parse and CSP hashes match.');
