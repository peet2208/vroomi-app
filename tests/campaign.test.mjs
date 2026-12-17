import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.js';

async function visit(path, DB, options={}) {
  const jobs=[];
  const request=new Request('https://fixture.invalid'+path,options);
  const ASSETS={fetch:r=>new Response(new URL(r.url).pathname)};
  const response=await worker.fetch(request,{DB,ASSETS},{waitUntil:job=>jobs.push(job)});
  assert.equal(response.status,200);
  assert.equal(await response.text(),new URL(request.url).pathname);
  return jobs;
}

test('guide and home share a normalized atomic campaign counter',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_campaign_clicks.sql',import.meta.url),'utf8'));
  const DB={prepare:sql=>({bind:(...args)=>({run:()=>db.prepare(sql).run(...args)})})};
  for(const path of ['/guide?ref=peet','/?ref=PeEt','/guide?ref=_A-'+'1'.repeat(29)]){
    const jobs=await visit(path,DB);
    assert.equal(jobs.length,1);
    await Promise.all(jobs);
  }
  assert.deepEqual(db.prepare('SELECT code,click_count FROM campaign_clicks ORDER BY code').all()
    .map(row=>[row.code,row.click_count]),[['_a-'+'1'.repeat(29),1],['peet',2]]);
  db.close();
});

test('ignore invalid, duplicate, bot, HEAD and speculative requests',async()=>{
  const DB={prepare:()=>assert.fail('unexpected SQL')};
  for(const path of ['/guide','/guide?ref=','/?ref=a&ref=b','/guide?ref=x%20','/?ref=ก','/?ref=a.b','/?ref='+'a'.repeat(33),'/privacy?ref=a']){
    assert.deepEqual(await visit(path,DB),[]);
  }
  for(const options of [{method:'HEAD'},{headers:{Purpose:'prefetch'}},{headers:{'Sec-Purpose':'prefetch;prerender'}},{headers:{'User-Agent':'Googlebot/2.1'}}]){
    assert.deepEqual(await visit('/guide?ref=peet',DB,options),[]);
  }
});

test('assets respond before D1 settles and tolerate missing or failing D1',{timeout:2000},async()=>{
  for(const path of ['/guide?ref=peet','/?ref=peet']){
    assert.deepEqual(await visit(path,undefined),[]);
    await Promise.all(await visit(path,{prepare(){throw Error('offline')}}));
    const pending=Promise.withResolvers();
    const jobs=await visit(path,{prepare:()=>({bind:()=>({run:()=>pending.promise})})});
    assert.equal(jobs.length,1);
    pending.reject(Error('D1 unavailable'));
    await Promise.all(jobs);
  }
});
