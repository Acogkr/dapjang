import test from 'node:test';
import assert from 'node:assert/strict';
import { koreaDay } from '@reply/shared/domain';
import { peopleFixture, type FixtureStep } from './helpers/people-fixture.ts';

type Fixture = ReturnType<typeof peopleFixture>;
type RequestError = Error & { code:string; status:number };

function deferred() {
 let resolve!:()=>void;
 const promise=new Promise<void>(done=>{resolve=done;});
 return {promise,resolve};
}
function outcome<T>(promise:Promise<T>) {
 return promise.then(value=>({ok:true as const,value}),error=>({ok:false as const,error: error as RequestError}));
}
function errorCode(code:string,status:number) {
 return (error:unknown)=>{
  assert.ok(error instanceof Error);
  assert.equal((error as RequestError).code,code);
  assert.equal((error as RequestError).status,status);
  return true;
 };
}
function account(h:Fixture) {
 const row=h.sql.prepare('SELECT free_used,credits,temporary_credits,active_job,active_source,active_since FROM accounts WHERE user_id=?').get('owner');
 assert.ok(row);
 return {...row};
}
function job(h:Fixture,id:string) {
 const row=h.sql.prepare('SELECT status,response_json,conversation_id FROM jobs WHERE id=?').get(id);
 assert.ok(row);
 return {...row};
}
function recordCount(h:Fixture) {
 return Number(h.sql.prepare('SELECT COUNT(*) AS n FROM conversations').get()!.n);
}
function recommendation() {
 return {requestId:crypto.randomUUID(),source:'상대: 이번 주 금요일 저녁에 만날까?',rawSource:'[친구] 이번 주 금요일 저녁에 만날까?'};
}
function twoOperationBarrier(h:Fixture,point:'afterFirst'|'beforeRun',match:(step:FixtureStep)=>boolean) {
 let arrivals=0;
 const gate=deferred();
 const pause=async()=>{if(++arrivals===2)gate.resolve();await gate.promise;};
 h.once(point,match,pause);
 h.once(point,match,pause);
 return {arrivals:()=>arrivals,release:gate.resolve};
}

test('a response lost after COMMIT replays the same job without another paid credit or record',async t=>{
 const h=peopleFixture(t),input=recommendation();
 h.sql.prepare('INSERT INTO accounts(user_id,day_key,free_used,credits) VALUES(?,?,?,?)').run('owner',koreaDay(),5,10);
 const lostResponse=new Error('Isolated response loss after COMMIT');
 let injected=0;
 h.once('afterBatch',step=>step.statements?.some(s=>s.query.startsWith("UPDATE jobs SET status = 'success'"))??false,()=>{
  injected++;
  assert.equal(job(h,input.requestId).status,'success');
  assert.equal(recordCount(h),1);
  assert.equal(account(h).active_job,null);
  throw lostResponse;
 });

 await assert.rejects(h.request('conversations','POST',input),error=>error===lostResponse);
 const committed=job(h,input.requestId);
 assert.equal(committed.status,'success');
 assert.equal(account(h).credits,9);
 assert.equal(account(h).active_job,null);
 const stored=JSON.parse(String(committed.response_json)).conversation;
 const replay=await h.request('conversations','POST',input);
 assert.deepEqual(replay.conversation,stored);
 assert.equal(replay.usage.credits,9);
 assert.equal(replay.usage.freeRemaining,0);
 assert.equal(account(h).credits,9);
 assert.equal(recordCount(h),1);
 assert.equal(h.calls.length,1);
 assert.equal(injected,1);
});

test('a completed job returns its committed usage when subsequent account queries are unavailable',async t=>{
 const h=peopleFixture(t),input=recommendation();
 h.sql.prepare('INSERT INTO accounts(user_id,day_key,free_used,credits) VALUES(?,?,?,?)').run('owner',koreaDay(),5,10);
 let committed=false,postCommitQueries=0;
 const unavailable=()=>{postCommitQueries++;throw new Error('Account storage unavailable after COMMIT');};
 h.once('afterBatch',step=>step.statements?.some(s=>s.query.startsWith("UPDATE jobs SET status = 'success'"))??false,()=>{
  committed=true;
  h.once('beforeRun',step=>step.query==='INSERT INTO accounts (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING',unavailable);
  h.once('beforeFirst',step=>step.query==='SELECT * FROM accounts WHERE user_id = ?',unavailable);
 });
 const result=await h.request('conversations','POST',input);
 assert.equal(committed,true);
 assert.equal(postCommitQueries,0);
 assert.equal(result.usage.credits,9);
 assert.equal(result.usage.freeRemaining,0);
 assert.equal(account(h).credits,9);
 assert.equal(account(h).active_job,null);
 assert.equal(job(h,input.requestId).status,'success');
 assert.equal(recordCount(h),1);
 assert.equal(h.calls.length,1);
});

test('simultaneous identical IDs both read no job, then share one reservation and replay', {timeout:5000},async t=>{
 const h=peopleFixture(t),input=recommendation();
 const reads=twoOperationBarrier(h,'afterFirst',step=>step.query==='SELECT * FROM jobs WHERE id = ?'&&step.values?.[0]===input.requestId&&step.value===null);
 const entered=deferred(),finish=deferred();
 h.setRecommendGate(async()=>{entered.resolve();await finish.promise;});
 const first=outcome(h.request('conversations','POST',input));
 const second=outcome(h.request('conversations','POST',input));
 let results:Awaited<typeof first>[]=[];
 try {
  await entered.promise;
  const blocked=await Promise.race([first,second]);
  assert.equal(blocked.ok,false);
  if(!blocked.ok)errorCode('REQUEST_IN_PROGRESS',409)(blocked.error);
  assert.equal(reads.arrivals(),2);
  assert.equal(h.calls.length,1);
  assert.equal(account(h).free_used,1);
  assert.equal(account(h).active_job,input.requestId);
  assert.equal(job(h,input.requestId).status,'pending');
  assert.equal(recordCount(h),0);
 } finally {
  reads.release();finish.resolve();
  results=await Promise.all([first,second]);
 }
 const completed=results.filter(result=>result.ok);
 assert.equal(completed.length,1);
 assert.equal(results.filter(result=>!result.ok).length,1);
 const replay=await h.request('conversations','POST',input);
 assert.equal(replay.conversation.id,completed[0].value.conversation.id);
 assert.equal(job(h,input.requestId).status,'success');
 assert.equal(account(h).active_job,null);
 assert.equal(account(h).free_used,1);
 assert.equal(recordCount(h),1);
 assert.equal(h.calls.length,1);
});

test('deletion after ownership lookup makes a zero-row refinement fail and refund its paid credit', {timeout:5000},async t=>{
 const h=peopleFixture(t);
 const {conversation}=await h.request('conversations','POST',recommendation());
 h.sql.prepare('UPDATE accounts SET day_key=?,free_used=5,credits=10 WHERE user_id=?').run(koreaDay(),'owner');
 const before=account(h),entered=deferred(),resume=deferred();
 h.once('afterFirst',step=>step.query==='SELECT * FROM conversations WHERE id = ? AND user_id = ?'&&step.values?.[0]===conversation.id,async step=>{
  assert.ok(step.value);
  entered.resolve();await resume.promise;
 });
 const input={requestId:crypto.randomUUID(),selectedIndex:0,draftText:'금요일 저녁은 괜찮아.',feeling:'',tone:''};
 const running=outcome(h.request(`conversations/${conversation.id}/refine`,'POST',input));
 try {
  await entered.promise;
  await h.request(`conversations/${conversation.id}`,'DELETE');
  assert.equal(recordCount(h),0);
 } finally {resume.resolve();}
 const result=await running;
 assert.equal(result.ok,false);
 if(!result.ok)errorCode('REQUEST_EXPIRED',409)(result.error);
 assert.deepEqual(account(h),before);
 assert.equal(recordCount(h),0);
 assert.deepEqual(job(h,input.requestId),{status:'failed',response_json:null,conversation_id:conversation.id});
 assert.equal(h.calls.length,2);
 assert.equal(h.calls[1][4],input.draftText);
 await assert.rejects(h.request(`conversations/${conversation.id}`),errorCode('NOT_FOUND',404));
});

test('deleting a conversation clears cached job content and its original ID cannot recreate it',async t=>{
 const h=peopleFixture(t),input=recommendation();
 const {conversation}=await h.request('conversations','POST',input);
 const check={requestId:crypto.randomUUID(),text:'금요일 저녁에 만날 수 있어.'};
 await h.request(`conversations/${conversation.id}/check`,'POST',check);
 assert.equal(job(h,input.requestId).status,'success');
 assert.equal(job(h,check.requestId).status,'success');
 const before=account(h),calls=h.calls.length;
 await h.request(`conversations/${conversation.id}`,'DELETE');
 for(const id of [input.requestId,check.requestId])assert.deepEqual(job(h,id),{status:'deleted',response_json:null,conversation_id:null});
 assert.equal(recordCount(h),0);
 await assert.rejects(h.request('conversations','POST',input),errorCode('REQUEST_DELETED',410));
 await assert.rejects(h.request(`conversations/${conversation.id}/check`,'POST',check),errorCode('NOT_FOUND',404));
 assert.equal(recordCount(h),0);
 assert.equal(h.calls.length,calls);
 assert.deepEqual(account(h),before);
});

test('deleting a person clears their cached jobs while retaining detached conversations',async t=>{
 const h=peopleFixture(t);
 const {person}=await h.request('people','POST',{name:'친구',notes:'삭제할 참고 메모'});
 const input={...recommendation(),personId:person.id};
 const {conversation}=await h.request('conversations','POST',input);
 const check={requestId:crypto.randomUUID(),text:'금요일에 보자.'};
 await h.request(`conversations/${conversation.id}/check`,'POST',check);
 const before=account(h),calls=h.calls.length;
 await h.request(`people/${person.id}`,'DELETE');
 for(const id of [input.requestId,check.requestId])assert.deepEqual(job(h,id),{status:'deleted',response_json:null,conversation_id:null});
 const retained=(await h.request(`conversations/${conversation.id}`)).conversation;
 assert.equal(retained.personId,null);
 assert.equal(retained.threadId,null);
 assert.equal(retained.rawSource,input.rawSource);
 assert.equal((await h.request('people')).people.length,0);
 await assert.rejects(h.request('conversations','POST',input),errorCode('NOT_FOUND',404));
 await assert.rejects(h.request(`conversations/${conversation.id}/check`,'POST',check),errorCode('REQUEST_DELETED',410));
 assert.equal(recordCount(h),1);
 assert.equal(h.calls.length,calls);
 assert.deepEqual(account(h),before);
});

test('two people inserts starting at 99 allow exactly one addition and stop at 100', {timeout:5000},async t=>{
 const h=peopleFixture(t);
 const insert=h.sql.prepare('INSERT INTO people(id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,?)');
 for(let i=0;i<99;i++)insert.run(crypto.randomUUID(),'owner',`친구 ${i}`,i,i);
 const inserts=twoOperationBarrier(h,'beforeRun',step=>/^INSERT INTO people\b/.test(step.query??''));
 const results=await Promise.all([
  outcome(h.request('people','POST',{name:'동시 추가 A'})),
  outcome(h.request('people','POST',{name:'동시 추가 B'})),
 ]);
 assert.equal(inserts.arrivals(),2);
 assert.equal(results.filter(result=>result.ok).length,1);
 const rejected=results.filter(result=>!result.ok);
 assert.equal(rejected.length,1);
 errorCode('PEOPLE_LIMIT',400)(rejected[0].error);
 assert.equal(h.sql.prepare('SELECT COUNT(*) AS n FROM people WHERE user_id=?').get('owner')!.n,100);
 assert.equal((await h.request('people')).people.length,100);
 assert.equal(h.used(),0);
 assert.equal(h.calls.length,0);
});

test('a screenshot SELECT with zero prior changes still commits and replays one charged job',async t=>{
 const h=peopleFixture(t),input={requestId:crypto.randomUUID(),image:'data:image/jpeg;base64,/9j/ZW5k'};
 let injected=0;
 h.once('beforeBatch',step=>step.statements?.[0]?.query==='SELECT 1',()=>{
  // SELECT does not reset changes(); make the preceding DML affect zero rows.
  h.sql.prepare('UPDATE accounts SET credits=credits WHERE user_id=?').run('absent-account');
  assert.equal(h.sql.prepare('SELECT changes() AS n').get()!.n,0);
  injected++;
 });
 const first=await h.request('screenshots','POST',input);
 const replay=await h.request('screenshots','POST',input);
 assert.deepEqual(replay.reading,first.reading);
 assert.equal(job(h,input.requestId).status,'success');
 assert.ok(!String(job(h,input.requestId).response_json).includes('base64'));
 assert.equal(account(h).active_job,null);
 assert.equal(account(h).free_used,1);
 assert.equal(replay.usage.freeRemaining,4);
 assert.equal(recordCount(h),0);
 assert.equal(h.calls.length,1);
 assert.equal(injected,1);
});
