import test from 'node:test';
import type { ReplyContext } from '@reply/shared/reply-context';
import assert from 'node:assert/strict';
import {deleteVoiceWithRecovery} from '../apps/web/lib/voice-client.ts';
import {peopleFixture} from './helpers/people-fixture.ts';
import {hasRepeatedReplies} from '@reply/shared/reply-quality';
import {prepareReplyContext} from '@reply/shared/reply-context';
import {recommend,ServiceError} from '@reply/api/ai';

const content=(text:string)=>({id:crypto.randomUUID(),text});
test('voice saves are bounded, account-owned and idempotent without consuming AI quota',async t=>{
 const h=peopleFixture(t),input=content('응 좋아. 시간 정해지면 알려줘.');
 const a=await h.request('voice','POST',input);assert.equal(a.examples.length,1);
 await h.request('voice','POST',input);await h.request('voice','POST',content('  '+input.text+'  '));
 assert.equal((await h.request('voice')).examples.length,1);
 await h.request('voice','POST',content('나는 조금 어려울 것 같아.'));await h.request('voice','POST',content('괜찮아, 다음에 보자.'));
 await assert.rejects(h.request('voice','POST',content('네 번째 문장')),(e:unknown)=>e instanceof Error && "code" in e && e.code==='VOICE_FULL');
 await assert.rejects(h.request('voice','POST',content('가'.repeat(301))));
 assert.equal(h.used(),0);assert.equal(h.calls.length,0);
 h.user('other');assert.equal((await h.request('voice')).examples.length,0);
 await assert.rejects(h.request(`voice/${input.id}`,'DELETE'),(e:unknown)=>e instanceof Error && "code" in e && e.code==='NOT_FOUND');
 await assert.rejects(h.request('voice','POST',input),(e:unknown)=>e instanceof Error && "code" in e && e.code==='REQUEST_CONFLICT');
 h.user('owner');await h.request(`voice/${input.id}`,'DELETE');assert.equal((await h.request('voice')).examples.length,2);
 await h.request('voice','POST',content('새 예시를 남길게.'));assert.equal((await h.request('voice')).examples.length,3);assert.equal(h.used(),0);
});

test('only this account’s explicitly saved examples reach the recommendation context',async t=>{
 const h=peopleFixture(t);h.user('other');await h.request('voice','POST',content('다른 계정의 문장'));
 h.user('owner');await h.request('voice','POST',content('응 좋아. 알려줘.'));
 await h.request('conversations','POST',{requestId:crypto.randomUUID(),source:'상대: 이번 주말에 시간 괜찮아?'});
 assert.deepEqual((h.calls[0][4] as ReplyContext).voiceExamples,['응 좋아. 알려줘.']);assert.equal(h.used(),1);
 const [item]=(await h.request('voice')).examples;await h.request(`voice/${item.id}`,'DELETE');
 await h.request('conversations','POST',{requestId:crypto.randomUUID(),source:'상대: 다음 주에는 볼 수 있어?'});
 assert.deepEqual((h.calls[1][4] as ReplyContext).voiceExamples,[]);
});

test('recent work is ordered by editing time, never another account, and survives a renamed person',async t=>{
 const h=peopleFixture(t);const {person}=await h.request('people','POST',{name:'민수'});
 const first=(await h.request('conversations','POST',{requestId:crypto.randomUUID(),source:'상대: 먼저 한 이야기야.',personId:person.id})).conversation;
 const second=(await h.request('conversations','POST',{requestId:crypto.randomUUID(),source:'상대: 나중에 한 이야기야.'})).conversation;
 h.sql.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(Date.now()+10,first.id);
 await h.request(`people/${person.id}`,'PATCH',{name:'친구 민수'});
 const recent=(await h.request('me')).recentConversation;assert.ok(recent);assert.equal(recent.id,first.id);assert.equal(recent.personName,'친구 민수');
 h.user('other');assert.equal((await h.request('me')).recentConversation,null);
 h.user('owner');await h.request(`conversations/${first.id}`,'DELETE');assert.equal((await h.request('me')).recentConversation?.id,second.id);
});

test('equivalent answers reject punctuation and spacing tricks while allowing genuinely different content',()=>{
 assert.equal(hasRepeatedReplies([{text:'괜찮아!'},{text:' 괜찮아. '},{text:'사정은 이해해. 이번엔 어렵겠어.'}]),true);
 assert.equal(hasRepeatedReplies([{text:'ＯＫ'},{text:'ok!'},{text:'다른 답장'}]),true);
 assert.equal(hasRepeatedReplies([{text:'이번에는 어려워.'},{text:'이번 주는 쉬고 싶어서 이번에는 어려워.'},{text:'이번에는 어렵겠어. 다음 일정은 따로 이야기하자.'}]),false);
});

test('voice bounds and example-only instructions travel in the existing single Responses request',async()=>{
 const before=globalThis.fetch;let calls=0;
 globalThis.fetch=async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));assert.deepEqual(JSON.parse(body.input).context.voiceExamples,['토요일 부산에서 보자!']);assert.match(body.instructions,/이름·날짜·장소·금액/);assert.match(body.instructions,/조사·동의어·끝말만 바꾼 세 문장은 금지/);return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({title:'답장',replies:[{label:'짧게',text:'이번에는 어려워.',checks:[]},{label:'설명',text:'이번에는 어려워. 이번 주는 쉬려고 해.',checks:[]},{label:'대안',text:'이번에는 어렵겠어. 다음에 다시 이야기하자.',checks:[]}]})}]}]});};
 try {await recommend('unit-only','gpt-6-luna','상대: 이번 모임에 올 수 있어?','친구',{voiceExamples:['토요일 부산에서 보자!']});assert.equal(calls,1);assert.throws(()=>prepareReplyContext({voiceExamples:['가'.repeat(301)]}));assert.throws(()=>prepareReplyContext({voiceExamples:['1','2','3','4']}));}
 finally{globalThis.fetch=before;}
});

test('duplicate provider answers fail rather than charging for three copies or making a retry call',async()=>{
 const before=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({title:'확인',replies:['알겠어.',' 알겠어! ','고마워.'].map(text=>({label:'확인',text,checks:[]}))})}]}]});};
 try{await assert.rejects(recommend('unit-only','gpt-6-luna','상대: 나중에 알려줄게.',''),(e:unknown)=>e instanceof ServiceError&&e.code==='AI_INVALID');assert.equal(calls,1);}finally{globalThis.fetch=before;}
});


test('lost delete responses reconcile the actual list while genuine failures remain visible',async()=>{
 const id=crypto.randomUUID(),item={id,text:'예시',createdAt:1};let removed=0,listed=0;
 const result=await deleteVoiceWithRecovery(id,async()=>{removed++;throw new Error('Response lost');},async()=>{listed++;return [];});
 assert.deepEqual(result,[]);assert.equal(removed,1);assert.equal(listed,1);
 const failure=new Error('Delete failed');await assert.rejects(deleteVoiceWithRecovery(id,async()=>{throw failure;},async()=>[item]),error=>error===failure);
 await assert.rejects(deleteVoiceWithRecovery(id,async()=>{throw failure;},async()=>{throw new Error('Also offline');}),error=>error===failure);
 let unexpectedReads=0;assert.deepEqual(await deleteVoiceWithRecovery(id,async()=>[],async()=>{unexpectedReads++;return [];}),[]);assert.equal(unexpectedReads,0);
});
