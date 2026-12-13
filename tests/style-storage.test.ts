import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleFixture} from './helpers/people-fixture.ts';

const input=()=>({requestId:crypto.randomUUID(),source:'민수: 토요일 오후 세 시에 조용한 카페에서 만나자.\n나: 나는 네 시부터 가능해.\n민수: 그럼 네 시로 정하고 장소도 미리 골라두자.',target:'민수',relationship:'친구'});
const code=(expected:string)=>(error:unknown)=>error instanceof Error&&'code' in error&&error.code===expected;

test('style creation stores grounded evidence and replays once with account isolation',async t=>{
 const h=peopleFixture(t),body=input();
 const first=await h.request('styles','POST',body);
 const replay=await h.request('styles','POST',body);
 assert.deepEqual(replay.analysis,first.analysis);
 assert.equal(h.calls.length,1);assert.equal(h.used(),1);
 assert.ok(body.source.includes(first.analysis.report.observations[0].quote));
 assert.equal((await h.request('styles')).items[0].id,first.analysis.id);
 assert.deepEqual((await h.request(`styles/${first.analysis.id}`)).analysis,first.analysis);
 h.user('other');assert.equal((await h.request('styles')).items.length,0);
 await assert.rejects(h.request(`styles/${first.analysis.id}`),code('NOT_FOUND'));
 h.user('owner');await h.request(`styles/${first.analysis.id}`,'DELETE');
 await assert.rejects(h.request('styles','POST',body),code('REQUEST_DELETED'));
 assert.equal(h.calls.length,1);
});

test('a failed style provider refunds and clears the active request',async t=>{
 const h=peopleFixture(t);h.fail(true);
 await assert.rejects(h.request('styles','POST',input()),code('AI_UNAVAILABLE'));
 assert.equal(h.used(),0);assert.equal(h.calls.length,1);
 assert.equal(h.sql.prepare('SELECT active_job FROM accounts WHERE user_id=?').get('owner')?.active_job,null);
 assert.equal((await h.request('styles')).items.length,0);
});

test('an unknown style speaker is rejected before provider calls and quota reservation',async t=>{
 const h=peopleFixture(t);
 await assert.rejects(h.request('styles','POST',{...input(),target:'없는 사람'}),code('TARGET_NOT_FOUND'));
 assert.equal(h.calls.length,0);assert.equal(h.used(),0);
});
