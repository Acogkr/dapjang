import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleFixture} from './helpers/people-fixture.ts';
import type {RecordExportInfo} from '@reply/api/record-exports';
type ExportData = {format:string;version:number;conversations:{title:string;source:string;replies:{label:string;text:string}[]}[]};

function seed(h:ReturnType<typeof peopleFixture>) {
  h.sql.prepare('INSERT INTO conversations(id,user_id,title,source,replies_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),'owner','내 대화','나: 내일 이야기하자.',JSON.stringify([{label:'답장',text:'좋아.'}]),1,1);
  h.sql.prepare('INSERT INTO conversations(id,user_id,title,source,replies_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),'other','다른 계정','다른 계정의 비공개 대화','[]',1,1);
  h.sql.prepare('INSERT INTO orders(id,user_id,amount,credits,status,payment_key,created_at) VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),'owner',3000,100,'paid','private-payment-placeholder',1);
}

test('D1 records export to a private R2 download without secrets, AI calls or quota use',async t=>{
  const h=peopleFixture(t);seed(h);
  assert.deepEqual(await (await h.http('exports')).json(),{file:null});
  const created=await h.http('exports','POST',{});assert.equal(created.status,200);
  const metadata=await created.json() as {file:RecordExportInfo};assert.ok(metadata.file.bytes>0);
  assert.equal(h.bucket.objects.size,1);
  const response=await h.http('exports/file');assert.equal(response.status,200);
  assert.match(response.headers.get('content-disposition')!,/attachment; filename=/);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  const data=await response.json() as ExportData;assert.equal(data.format,'dapjang-records');assert.equal(data.version,1);
  assert.equal(data.conversations.length,1);assert.equal(data.conversations[0].source,'나: 내일 이야기하자.');
  assert.deepEqual(data.conversations[0].replies,[{label:'답장',text:'좋아.'}]);
  const text=JSON.stringify(data);
  for(const forbidden of ['다른 계정','private-payment-placeholder','payment_key','user_id','OPENAI_API_KEY','jobs']) assert.ok(!text.includes(forbidden));
  assert.equal(h.calls.length,0);assert.equal(h.used(),0);
});

test('exports are isolated by authenticated owner and callers cannot supply another owner or object key',async t=>{
  const h=peopleFixture(t);seed(h);await h.http('exports','POST',{});
  h.user('other');assert.equal((await h.http('exports/file')).status,404);
  assert.deepEqual(await (await h.http('exports')).json(),{file:null});
  assert.equal((await h.http('exports','POST',{userId:'owner'})).status,400);
  assert.equal((await h.http('exports','POST',{key:[...h.bucket.objects.keys()][0]})).status,400);
  await h.http('exports','DELETE',{});assert.equal(h.bucket.objects.size,1);
  await h.http('exports','POST',{});assert.equal(h.bucket.objects.size,2);
  const data=await (await h.http('exports/file')).json() as ExportData;assert.equal(data.conversations[0].title,'다른 계정');
  h.user(null);assert.equal((await h.http('exports')).status,401);assert.equal((await h.http('exports/file')).status,401);
  assert.equal((await h.http('exports','POST',{})).status,401);
});

test('rebuilding replaces only one export and deleting that file preserves D1 records',async t=>{
  const h=peopleFixture(t);seed(h);
  await h.http('exports','POST',{});await h.http('exports','POST',{});assert.equal(h.bucket.objects.size,1);
  await h.http('exports','DELETE',{});assert.equal(h.bucket.objects.size,0);
  assert.equal((await h.http('exports/file')).status,404);
  assert.equal(h.sql.prepare('SELECT count(*) AS n FROM conversations').get()!.n,2);
  assert.equal((await h.http('exports','DELETE',{})).status,200);
});

test('storage failures keep the previous export and never charge AI usage',async t=>{
  const h=peopleFixture(t);seed(h);await h.http('exports','POST',{});
  const original=[...h.bucket.objects.values()][0].bytes;
  h.bucket.fail('put');assert.equal((await h.http('exports','POST',{})).status,503);
  assert.deepEqual([...h.bucket.objects.values()][0].bytes,original);
  h.bucket.fail('get');assert.equal((await h.http('exports/file')).status,503);
  h.bucket.fail('head');assert.equal((await h.http('exports')).status,503);
  h.bucket.fail('delete');assert.equal((await h.http('exports','DELETE',{})).status,503);assert.equal(h.bucket.objects.size,1);
  h.storage(false);assert.equal((await h.http('exports','POST',{})).status,503);
  assert.equal(h.calls.length,0);assert.equal(h.used(),0);
});

test('oversized exports fail explicitly before overwriting a valid archive',async t=>{
  const h=peopleFixture(t);seed(h);await h.http('exports','POST',{});
  const old=[...h.bucket.objects.values()][0].bytes;
  const add=h.sql.prepare('INSERT INTO text_revisions(id,user_id,original,result_text,created_at,updated_at) VALUES(?,?,?,?,?,?)');
  for(let i=0;i<501;i++)add.run(String(i),'owner','내용','결과',1,1);
  const tooMany=await h.http('exports','POST',{});assert.equal(tooMany.status,413);
  assert.equal((await tooMany.json() as {code:string}).code,'EXPORT_TOO_LARGE');
  h.sql.exec('DELETE FROM text_revisions');
  add.run('large','owner','가'.repeat(3*1024*1024),'결과',1,1);
  assert.equal((await h.http('exports','POST',{})).status,413);
  assert.deepEqual([...h.bucket.objects.values()][0].bytes,old);
});

test('export mutations reject cross-origin requests and unsupported paths',async t=>{
  const h=peopleFixture(t);
  assert.equal((await h.http('exports','POST',{}, {Origin:'https://foreign.invalid'})).status,403);
  assert.equal((await h.http('exports','POST',{}, {'Content-Type':'text/plain'})).status,415);
  assert.equal((await h.http('exports/unknown')).status,404);
  assert.equal(h.bucket.objects.size,0);
});
