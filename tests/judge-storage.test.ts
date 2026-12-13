import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleFixture} from './helpers/people-fixture.ts';
const input=()=>({requestId:crypto.randomUUID(),source:'서윤: 오늘 못 갈 것 같아. 미안해.\n나: 나 벌써 나왔는데 왜 이제 말해?\n서윤: 더 일찍 말할 수 있었어.',relationship:'연인'});
const code=(expected:string)=>(error:unknown)=>error instanceof Error&&'code' in error&&error.code===expected;
test('judgment saves once, replays without another charge, isolates accounts and supports deletion',async t=>{
 const h=peopleFixture(t),body=input();
 const first=await h.request('judgments','POST',body);
 assert.deepEqual((await h.request('judgments','POST',body)).judgment,first.judgment);
 assert.equal(h.calls.length,1);assert.equal(h.used(),1);
 assert.equal((await h.request('judgments')).items[0].id,first.judgment.id);
 assert.deepEqual((await h.request(`judgments/${first.judgment.id}`)).judgment,first.judgment);
 h.user('other');await assert.rejects(h.request(`judgments/${first.judgment.id}`),code('NOT_FOUND'));
 assert.equal((await h.request('judgments')).items.length,0);
 h.user('owner');await h.request(`judgments/${first.judgment.id}`,'DELETE');
 await assert.rejects(h.request('judgments','POST',body),code('REQUEST_DELETED'));
 assert.equal(h.calls.length,1);
});
test('failed judgment refunds the reserved use and clears the active job',async t=>{
 const h=peopleFixture(t);h.fail(true);
 await assert.rejects(h.request('judgments','POST',input()),code('AI_UNAVAILABLE'));
 assert.equal(h.used(),0);assert.equal((await h.request('judgments')).items.length,0);
 assert.equal(h.sql.prepare('SELECT active_job FROM accounts WHERE user_id=?').get('owner')?.active_job,null);
});
test('unsupported chat participants and unauthenticated requests do not reserve quota',async t=>{
 const h=peopleFixture(t);
 await assert.rejects(h.request('judgments','POST',{...input(),source:'서윤: 안녕, 오늘 볼래?\n민수: 그래, 오늘 시간 있어.'}),code('JUDGE_PARTICIPANTS'));
 assert.equal(h.calls.length,0);assert.equal(h.used(),0);
 h.user(null);assert.equal((await h.http('judgments','POST',input())).status,401);
});
