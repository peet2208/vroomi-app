// TRUST-004 real WebCrypto smoke checks. No network or real credentials.
import {readFileSync} from 'node:fs';
import {webcrypto,createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
function extract(a,b){const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j)}
const code=extract('function getSigningSecret(env)','async function createSessionToken')+extract('async function pkceChallenge','async function handleAuthGoogle');
const f=new Function('crypto','AUTH_DEFAULT_ORIGINS',code+';return {randomSecret,sessionDigest,pkceChallenge,hmacSign,parseCookies,isAllowedAuthOrigin,requestOriginOK}')(webcrypto,['https://vroomi.app','https://vroomi-app.peet2208.workers.dev']);
let n=0; const test=async(name,fn)=>{await fn();n++;console.log('PASS',name)};
const env={SESSION_SECRET:'synthetic-independent-session-secret-123456789',GOOGLE_CLIENT_SECRET:'other'};
await test('real random tokens unique and 256-bit',()=>{const a=Array.from({length:128},()=>f.randomSecret());assert.equal(new Set(a).size,128);assert(a.every(x=>/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').length===32))});
const token='v2.'+f.randomSecret();
await test('real HMAC matches independent Node crypto',async()=>assert.equal(await f.sessionDigest(token,env),createHmac('sha256',env.SESSION_SECRET).update('vroomi/session/v2:'+token).digest('base64url')));
await test('changed token or secret changes digest',async()=>{const a=await f.sessionDigest(token,env);assert.notEqual(a,await f.sessionDigest('v2.'+f.randomSecret(),env));assert.notEqual(a,await f.sessionDigest(token,{...env,SESSION_SECRET:'another-synthetic-independent-key-123456'}))});
await test('invalid or reused Google secret fails closed',async()=>{assert.equal(await f.sessionDigest(token,{...env,SESSION_SECRET:env.GOOGLE_CLIENT_SECRET}),null);assert.equal(await f.sessionDigest(token,{...env,GOOGLE_CLIENT_SECRET:env.SESSION_SECRET}),null);assert.equal(await f.sessionDigest('v2.invalid',env),null)});
await test('RFC 7636 PKCE SHA256 known vector',async()=>assert.equal(await f.pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'));
await test('native Headers duplicate cookie rejected',()=>{const r=new Request('https://vroomi.app/',{headers:{Cookie:'__Host-vroomi_session=one; __Host-vroomi_session=two; malformed=%ZZ'}});assert.equal(f.parseCookies(r)['__Host-vroomi_session'],undefined);assert.equal(f.parseCookies(r).malformed,undefined)});
await test('native Request origin guard',()=>{const r=new Request('https://vroomi.app/api/sync',{method:'POST',headers:{Origin:'https://vroomi.app','Sec-Fetch-Site':'same-origin'}});assert(f.requestOriginOK(r,true));assert(!f.requestOriginOK(new Request(r.url,{method:'POST'}),true));assert(!f.isAllowedAuthOrigin(new Request('https://evil.example.test'),env))});
console.log(n+'/'+n+' actual WebCrypto/native platform checks passed');
