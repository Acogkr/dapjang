import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:5182';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(path, method = 'GET', body) {
 const response = await fetch(`${base}/api/${path}`, { method, headers: { ...(method === 'GET' ? {} : {'Content-Type':'application/json'}), Origin:base }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
 const data = await response.json();
 assert.ok(response.ok, `${method} ${path}: HTTP ${response.status} (${data.code || 'unknown'})`);
 return data;
}
let ready = false;
for (let i = 0; i < 120; i++) {
 try { const response = await fetch(base, {signal:AbortSignal.timeout(1000)});if(response.ok){ready=true;break;} } catch { /* startup */ }
 await delay(500);
}
assert.ok(ready, 'Start npm run dev in another terminal');
const profile = await api('me');
assert.equal(profile.authProvider, 'local', 'Smoke tests only run against local development');
assert.equal(profile.aiMode, 'mock', 'Smoke tests refuse to call a paid AI provider');
assert.equal(profile.user.email,'demo@example.invalid');
const ticketId = crypto.randomUUID();
const credited = await api('billing/temporary','POST',{requestId:ticketId,packId:'100'});
assert.equal(credited.ticket.credits,100);
assert.equal((await api('billing/temporary','POST',{requestId:ticketId,packId:'100'})).usage.temporaryCredits, credited.usage.temporaryCredits);
const source='나: 오늘 약속 바꾸기 전에 말해줬으면 좋겠어.\n서윤: 미안해 오빠ㅠ 내일은 내가 미리 연락할게.';
const generated = await api('conversations','POST',{requestId:crypto.randomUUID(),source,relationship:'연인'});
const id = generated.conversation.id;
try {
 assert.equal(generated.conversation.replies.length,3);
 assert.ok((await api('conversations')).items.some(item=>item.id===id));
 assert.equal((await api(`conversations/${id}`)).conversation.source,source);
 const saved = await api(`conversations/${id}`,'PATCH',{selectedIndex:0,feeling:'',tone:'',finalText:'내일은 미리 알려줘.'});
 assert.equal(saved.conversation.finalText,'내일은 미리 알려줘.');
 await api('exports','POST',{});
 const archive = await api('exports/file');
 assert.ok(archive.conversations.some(item=>item.id===id));
 assert.ok(!JSON.stringify(archive).includes('local-demo-not-an-api-key'));
 const response = await fetch(`${base}/api/conversations`, {method:'POST',headers:{'Content-Type':'application/json',Origin:'https://evil.invalid'},body:JSON.stringify({requestId:crypto.randomUUID(),source})});
 assert.equal(response.status,403);
 console.log('Local Worker smoke passed: synthetic AI, D1 save/read/edit, idempotent demo tickets, R2 export, cross-origin rejection.');
} finally {
 await api(`conversations/${id}`,'DELETE',{});
 await api('exports','DELETE',{});
}
