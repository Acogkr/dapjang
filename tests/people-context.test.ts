import test from 'node:test';
import type { ReplyContext } from '@reply/shared/reply-context';
import assert from 'node:assert/strict';
import {peopleFixture} from './helpers/people-fixture.ts';
import {recentReplyContext} from '@reply/shared/people';

test('person topics isolate context from another person and another topic',async t=>{
 const h=peopleFixture(t);
 const {person:a}=await h.request('people','POST',{name:'민수',notes:'일정은 금요일',myTone:'반말, 짧게'});
 const {person:b}=await h.request('people','POST',{name:'민수',notes:'동명이인'});
 const post=(personId:string,threadId:string|null,source:string)=>h.request('conversations','POST',{requestId:crypto.randomUUID(),personId,threadId,source,purpose:'약속 정하기',mustInclude:'금요일 저녁'});
 const {conversation:first}=await post(a.id,null,'상대: 일정은 언제가 괜찮아?');
 const {conversation:other}=await post(a.id,null,'상대: 회비를 먼저 보내줄래?');
 await post(b.id,null,'상대: 다른 사람의 비밀 일정');
 const {conversation:follow}=await post(a.id,first.id,'상대: 금요일 몇 시에 볼까?');
 const context=h.calls.at(-1)![4] as ReplyContext;
 assert.equal(context.purpose,'약속 정하기');assert.equal(context.mustInclude,'금요일 저녁');
 assert.equal(context.person?.notes,'일정은 금요일');assert.equal(context.person?.myTone,'반말, 짧게');
 assert.deepEqual(context.previous?.map(x=>x.source),[first.source]);
 assert.equal(follow.threadId,first.id);assert.notEqual(follow.threadId,other.id);
 const topics=(await h.request(`people/${a.id}`)).topics;assert.equal(topics.length,2);
 h.user('intruder');
 for(const path of [`people/${a.id}`,`conversations/${first.id}`])await assert.rejects(h.request(path),(e:unknown)=>e instanceof Error && "code" in e && e.code==='NOT_FOUND');
 await assert.rejects(post(a.id,first.id,'상대: 이걸 참조해보자'),(e:unknown)=>e instanceof Error && "code" in e && e.code==='NOT_FOUND');assert.equal(h.used(),0);
});

test('deleting a person clears reference notes, detaches records, and keeps original conversation',async t=>{
 const h=peopleFixture(t);const {person}=await h.request('people','POST',{name:'친구',notes:'지울 내용'});
 const {conversation:c}=await h.request('conversations','POST',{requestId:crypto.randomUUID(),personId:person.id,source:'상대: 오늘 무슨 일이야?',rawSource:'[친구] 오늘 무슨 일이야?'});
 h.user('other');await assert.rejects(h.request(`people/${person.id}`,'DELETE'),(e:unknown)=>e instanceof Error && "code" in e && e.code==='NOT_FOUND');h.user('owner');
 await h.request(`people/${person.id}`,'DELETE');assert.equal((await h.request('people')).people.length,0);
 const stored=(await h.request(`conversations/${c.id}`)).conversation;
 assert.equal(stored.personId,null);assert.equal(stored.threadId,null);assert.equal(stored.rawSource,'[친구] 오늘 무슨 일이야?');
 assert.equal(Number(h.sql.prepare('SELECT COUNT(*) AS n FROM jobs WHERE conversation_id=?').get(c.id)!.n),0);
});

test('screenshots replay without another charge, refund on failure, and persist text but no image',async t=>{
 const h=peopleFixture(t),image='data:image/jpeg;base64,/9j/ZW5k',requestId=crypto.randomUUID();
 const first=await h.request('screenshots','POST',{image,requestId});const replay=await h.request('screenshots','POST',{image,requestId});
 assert.deepEqual(first.reading,replay.reading);assert.equal(h.calls.length,1);assert.equal(h.used(),1);
 const job=h.sql.prepare('SELECT response_json FROM jobs WHERE id=?').get(requestId)!;
 assert.ok(!String(job.response_json).includes('base64'));assert.ok(String(job.response_json).includes('금요일'));
 h.fail(true);await assert.rejects(h.request('screenshots','POST',{image,requestId:crypto.randomUUID()}),(e:unknown)=>e instanceof Error && "code" in e && e.code==='AI_UNAVAILABLE');assert.equal(h.used(),1);
 await assert.rejects(h.request('screenshots','POST',{image:'https://example.invalid/picture',requestId:crypto.randomUUID()}));assert.equal(h.calls.length,2);
});

test('expression checks belong to an owned record and share the quota and retry policy',async t=>{
 const h=peopleFixture(t);const {conversation:c}=await h.request('conversations','POST',{requestId:crypto.randomUUID(),source:'나: 다음 주에 만나자.'});
 const payload={requestId:crypto.randomUUID(),text:'내가 고친 답장'};
 await h.request(`conversations/${c.id}/check`,'POST',payload);await h.request(`conversations/${c.id}/check`,'POST',payload);
 assert.equal(h.used(),2);assert.equal(h.calls.length,2);
 const stored=(await h.request(`conversations/${c.id}`)).conversation;assert.deepEqual(stored.review,{text:payload.text,checks:[]});
 h.user('other');await assert.rejects(h.request(`conversations/${c.id}/check`,'POST',{...payload,requestId:crypto.randomUUID()}),(e:unknown)=>e instanceof Error && "code" in e && e.code==='NOT_FOUND');assert.equal(h.calls.length,2);
});

test('remembered context is bounded, chronological, and never treats a chosen draft as sent',()=>{
 const rows=[{source:'a'.repeat(3000),final_text:'b'.repeat(1000),replies_json:'[]',selected_index:null},{source:'older',final_text:'',replies_json:'[{"text":"선택만 한 답장"}]',selected_index:0},{source:'too old',final_text:'',replies_json:'[]',selected_index:null}];
 const context=recentReplyContext(rows);assert.equal(context.length,2);assert.equal(context[0].source,'older');assert.equal(context[0].selectedDraft,'선택만 한 답장');assert.equal(context[1].source.length,1600);assert.equal(context[1].selectedDraft.length,600);assert.equal(Object.hasOwn(context[0],'sent'),false);
});
