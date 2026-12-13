import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

test('standalone Worker respects auth decisions and serves sanitized public assets before app routes',async()=>{
  let authenticated=false,assets=0,routes=0,missingAsset=false;
  const env={ASSETS:{fetch:async(request:Request)=>{assets++;return new Response('asset',{status:!missingAsset&&new URL(request.url).pathname.endsWith('.js')?200:404});}}};
  const dependencies:Record<string,unknown>={
    'vinext/server/fetch-handler':{default:{fetch:async()=>{routes++;return new Response('app');}}},
    '@reply/api/runtime':{withEnvironment:(_env:unknown, action:()=>unknown)=>action()},
    '@reply/api/server':{handle:async()=>{routes++;return new Response('app');}},
    './development':{},
    '@reply/api/cloudflare-access':{accessRequest:async(request:Request)=>authenticated?request:new Response('denied',{status:401})},
  };
  const testModule={exports:{}};
  const code=ts.transpileModule(readFileSync(new URL('../apps/web/worker/cloudflare.ts',import.meta.url),'utf8').replaceAll('import.meta.env.DEV','false'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',code)((name:string)=>{if(!(name in dependencies))throw new Error(name);return dependencies[name];},testModule,testModule.exports);
  const worker=(testModule.exports as {default:{fetch(request:Request,env:unknown,ctx:unknown):Promise<Response>}}).default;
  const call=(path:string,method='GET')=>worker.fetch(new Request('https://app.example.invalid'+path,{method}),env,{});
  assert.equal((await call('/_next/static/app.js')).status,401);assert.equal(assets,0);assert.equal(routes,0);
  authenticated=true;
  assert.equal(await (await call('/_next/static/app.js')).text(),'asset');assert.equal(routes,0);
  assert.equal(await (await call('/')).text(),'app');assert.equal(routes,1);
  const previousAssets=assets;await call('/api/profile');await call('/api/exports','POST');
  assert.equal(assets,previousAssets);assert.equal(routes,3);
  missingAsset=true;
  const missing=await call('/_next/static/chunks/deploying.js');
  assert.equal(missing.status,404);assert.equal(missing.headers.get('Cache-Control'),'no-store');
  assert.equal(routes,3,'missing chunks must not fall through to an HTML app response');
});
