import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifeStore } from '../public/vroomi-life.js';
import { previewHTML } from '../scripts/life-preview.mjs';
import { readFile } from 'node:fs/promises';

function fixture() {
  let current = 'guest';
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null,
    setItem: (k,v) => map.set(k,v),
    removeItem: k => map.delete(k)
  };
  const open = scope => {
    current = scope;
    return lifeStore({scope, active:()=>current === scope, storage, locks:{request:async (_,fn)=>fn()}});
  };
  return {map,storage,open};
}
test('OFF returns original page byte for byte and ON pins the local module', async () => {
  assert.equal(await previewHTML(), await readFile(new URL('../public/index.html',import.meta.url),'utf8'));
  assert.match(await previewHTML(true), /module\.integrity = 'sha256-/);
});
test('separate guest, accounts and account generations, reject stale writes and cross restore', async () => {
  const {open, map} = fixture();
  const guest = open('guest');
  assert.equal(guest.read().revision, null);
  assert.equal(map.size,0);
  await guest.write(null, d=>d);
  const raw = guest.backup();
  const a = open('account:A');
  assert.throws(guest.read);
  await assert.rejects(guest.write(null,d=>d));
  await assert.rejects(a.restore(raw));
  await a.write(null,d=>d);
  for (const scope of ['account:B','account:A:generation:'+'x'.repeat(43),'legacy']) {
    assert.equal(open(scope).read().revision,null);
  }
  assert.equal(open('guest').backup(),raw);
});
test('storage errors, damaged JSON, incompatible versions and stale revisions never overwrite', async () => {
  const {open, storage, map} = fixture();
  const s = open('guest');
  await s.write(null,d=>d);
  const raw = s.backup();
  await assert.rejects(s.write(null,d=>d));
  await assert.rejects(s.restore(raw));
  storage.setItem = () => { throw Error('QuotaExceededError'); };
  await assert.rejects(s.write(s.read().revision,d=>d));
  assert.equal(s.backup(),raw);
  for (const bad of ['{','', '[]', raw.replace('"version":1','"version":2')]) {
    map.set(s.key,bad);
    assert.throws(s.read);
    await assert.rejects(s.write(null,d=>d));
    assert.equal(map.get(s.key),bad);
  }
  storage.getItem = () => { throw Error('denied'); };
  assert.throws(s.read);
});
test('Life clear and restore leave Driver intact',async()=>{
  const {open,map} = fixture();
  map.set('vroomi_logs_v1','driver');
  const s=open('guest');
  const revision=(await s.write(null,d=>d)).revision;
  const raw=s.backup();
  await s.clear(revision);
  assert.deepEqual([...map.keys()],['vroomi_logs_v1']);
  assert.notEqual((await s.restore(raw)).revision,revision);
  assert.equal(map.get('vroomi_logs_v1'),'driver');
});
