import test from 'node:test';
import assert from 'node:assert/strict';
import { createPendingRequests, clearPendingRequestStorage, PENDING_REQUEST_KEY, PENDING_TICKET_KEY } from '@reply/shared/pending-requests';
import { peopleFixture } from './helpers/people-fixture.ts';
import { koreaDay } from '@reply/shared/domain';

function storage() {
  const items = new Map<string,string>();
  return { items, getItem: (key:string) => items.get(key) ?? null, setItem: (key:string,value:string) => { items.set(key,value); }, removeItem: (key:string) => { items.delete(key); } };
}
test('an uncertain request reuses its ID after a page reload without retaining the prompt or screenshot', async () => {
  const s=storage(), signature=JSON.stringify({source:'나: 원본 대화는 보관하지 않음',image:'data:image/png;base64,secret-image-bytes'});
  const first=await createPendingRequests(()=>s).id('alice',signature);
  assert.equal(await createPendingRequests(()=>s).id('alice',signature),first);
  const stored=s.getItem(PENDING_REQUEST_KEY)!;
  assert.doesNotMatch(stored,/원본|source|image|base64|secret/);
  assert.deepEqual(Object.keys(JSON.parse(stored)).sort(),['fingerprint','owner','requestId']);
});
test('a different account or changed input never reuses another request receipt', async () => {
  const s=storage(), first=await createPendingRequests(()=>s).id('alice','same');
  const changed=await createPendingRequests(()=>s).id('alice','changed');
  const other=await createPendingRequests(()=>s).id('bob','changed');
  assert.notEqual(changed,first); assert.notEqual(other,changed);
});
test('success and an explicit new action clear both in-memory and stored receipt', async () => {
  const s=storage(), client=createPendingRequests(()=>s), first=await client.id('alice','same');
  client.clear(); assert.equal(s.getItem(PENDING_REQUEST_KEY),null);
  const next=await client.id('alice','same'); assert.notEqual(next,first);
  assert.equal(await createPendingRequests(()=>s).id('alice','same'),next);
});
test('quota-full storage still retains the current attempt in memory instead of reading an old receipt', async () => {
  const s=storage(); await createPendingRequests(()=>s).id('alice','old');
  const unavailable={...s,setItem(){throw new Error('Quota exceeded');},removeItem(){throw new Error('Storage blocked');}};
  const client=createPendingRequests(()=>unavailable), next=await client.id('alice','new');
  assert.equal(await client.id('alice','new'),next);
  client.clear(); assert.notEqual(await client.id('alice','new'),next);
});
test('blocked storage permits in-page retries and malformed saved entries are ignored', async () => {
  const client=createPendingRequests(()=>{throw new Error('Storage disabled');});
  const id=await client.id('alice','same'); assert.equal(await client.id('alice','same'),id);
  for(const broken of ['{','null','{"owner":"alice","fingerprint":"bad","requestId":"not-a-uuid"}']) {
    const s=storage();s.setItem(PENDING_REQUEST_KEY,broken);
    assert.match(await createPendingRequests(()=>s).id('alice','same'),/^[\da-f-]{36}$/);
  }
});
test('ticket receipts are independent, survive closing their dialog, and account cleanup removes both', async () => {
  const s=storage(), request=await createPendingRequests(()=>s).id('alice','recommend');
  const ticket=await createPendingRequests(()=>s,PENDING_TICKET_KEY).id('alice','100');
  assert.equal(await createPendingRequests(()=>s,PENDING_TICKET_KEY).id('alice','100'),ticket);
  assert.equal(await createPendingRequests(()=>s).id('alice','recommend'),request);
  assert.notEqual(await createPendingRequests(()=>s,PENDING_TICKET_KEY).id('alice','200'),ticket);
  clearPendingRequestStorage(()=>s); assert.equal(s.items.size,0);
});
test('a result lost on the last free use replays after reload with no additional provider call or charge', async t => {
  const h=peopleFixture(t), s=storage();
  h.sql.prepare('INSERT INTO accounts(user_id,day_key,free_used) VALUES(?,?,?)').run('owner',koreaDay(),4);
  const payload={source:'상대: 내일 오후에 만나도 괜찮을까?',rawSource:'상대: 내일 오후에 만나도 괜찮을까?'};
  const requestId=await createPendingRequests(()=>s).id('owner',JSON.stringify(payload));
  const original=await h.request('conversations','POST',{...payload,requestId});
  assert.equal(original.usage.freeRemaining,0);
  // Discard the first UI instance and its response, retaining only its tab storage.
  const recoveredId=await createPendingRequests(()=>s).id('owner',JSON.stringify(payload));
  const recovered=await h.request('conversations','POST',{...payload,requestId:recoveredId});
  assert.equal(recovered.conversation.id,original.conversation.id);
  assert.equal(recovered.usage.freeRemaining,0); assert.equal(h.calls.length,1); assert.equal(h.used(),5);
  const changed={source:'상대: 다음 주에 다시 만나면 어떨까?',rawSource:''};
  const freshId=await createPendingRequests(()=>s).id('owner',JSON.stringify(changed));
  await assert.rejects(h.request('conversations','POST',{...changed,requestId:freshId}),error=>Boolean(error&&typeof error==='object'&&'code'in error&&error.code==='QUOTA_EXCEEDED'));
  assert.equal(h.calls.length,1); assert.equal(h.used(),5);
});
