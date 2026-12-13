import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnvironment, env, providerFetch } from '@reply/api/runtime';
import { getRequestUser } from '@reply/api/auth';
import { developmentRequest, developmentEnvironment, developmentProvider } from '../apps/web/worker/development.ts';
import { recommend, analyzeStyle, judgeConversation } from '@reply/api/ai';

test('simultaneous Worker requests keep bindings and provider transports isolated', async () => {
 const seen = await Promise.all(['one', 'two'].map((name, index) => withEnvironment({OPENAI_MODEL: name}, async () => {
  await new Promise(resolve => setTimeout(resolve, index ? 2 : 10));
  const response = await providerFetch('https://provider.invalid');
  return [env.OPENAI_MODEL, await response.text()];
 }, async () => new Response(name))));
 assert.deepEqual(seen, [['one','one'],['two','two']]);
 assert.throws(() => env.DB, /unavailable/);
});

test('local identity is confined to loopback hosts and strips forged credentials', async () => {
 for (const host of ['app.example.invalid','192.168.0.2']) {
  const response = developmentRequest(new Request(`http://${host}/api/me`));
  assert.ok(response instanceof Response);assert.equal(response.status,403);
 }
 const request = developmentRequest(new Request('http://127.0.0.1/api/me', {headers:{'oai-authenticated-user-id':'victim','Cookie':'secret','Cf-Access-Jwt-Assertion':'secret'}}));
 assert.ok(request instanceof Request);
 assert.equal(request.headers.get('Cookie'), null);
 assert.equal(request.headers.get('Cf-Access-Jwt-Assertion'), null);
 assert.equal((await getRequestUser(request))!.userId, 'local-demo');
 assert.equal(await getRequestUser(new Request('https://app.example.invalid')), null);
});

test('development provider produces valid test outputs without a real key or network', async () => {
 const source = '나: 약속 바꾸기 전에 말해줬으면 좋겠어.\n서윤: 미안해 내일은 내가 미리 연락할게.';
 const runtime = developmentEnvironment({});
 await withEnvironment(runtime, async () => {
  const key = runtime.OPENAI_API_KEY!;
  assert.equal((await recommend(key,'test',source,'연인')).replies.length,3);
  assert.equal((await analyzeStyle(key,'test',source,'서윤','연인')).observations.length,1);
  assert.equal((await judgeConversation(key,'test',source,'연인')).status,'insufficient');
 }, developmentProvider);
 const live = developmentEnvironment({}, true);
 assert.equal(live.OPENAI_API_KEY, undefined);
 assert.equal(live.LOCAL_DEV_MOCK_AI, 'false');
});
