import test from 'node:test';
import assert from 'node:assert/strict';
import { withRequestDeadline } from '@reply/shared/request-deadline';

test('a request with no response releases the caller and aborts the transport', async () => {
  let signal: AbortSignal | undefined;
  await assert.rejects(withRequestDeadline(value => { signal=value; return new Promise(()=>{}); }, { timeoutMs:5 }), { name:'TimeoutError' });
  assert.equal(signal?.aborted,true);
});

test('deadline also covers a stalled response body after headers arrive', async () => {
  await assert.rejects(withRequestDeadline(async () => {
    const response = new Response(new ReadableStream({start(){}}), {headers:{'Content-Type':'application/json'}});
    return response.json();
  }, { timeoutMs:5 }), { name:'TimeoutError' });
});

test('completed requests retain their response and cancel the deadline', async () => {
  let signal:AbortSignal|undefined;
  assert.equal(await withRequestDeadline(async value=>{signal=value;return 'saved';},{timeoutMs:5}),'saved');
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(signal?.aborted,false);
});

test('caller cancellation propagates and an already canceled request never starts', async () => {
  const controller=new AbortController();const reason=new Error('dialog closed');
  const pending=withRequestDeadline(()=>new Promise(()=>{}),{signal:controller.signal});
  controller.abort(reason);await assert.rejects(pending,error=>error===reason);
  let called=false;
  await assert.rejects(withRequestDeadline(async()=>{called=true;},{signal:controller.signal}),error=>error===reason);
  assert.equal(called,false);
});

test('server errors preserve their identity for quota and authentication handling', async () => {
  const error=Object.assign(new Error('quota exceeded'),{status:429,code:'QUOTA_EXCEEDED'});
  await assert.rejects(withRequestDeadline(async()=>{throw error;}),cause=>cause===error);
});
