import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { z } from 'zod';
import * as domain from '@reply/shared/domain';
import * as quota from '@reply/api/quota-sql';
import * as people from '@reply/shared/people';
import * as ticketSql from '@reply/api/ticket-sql';
import * as styleInput from '@reply/shared/style-input';
import * as judgeInput from '@reply/shared/judge-input';
import type {JudgeRecord} from '@reply/shared/judge-types';
import type { StyleRecord } from '@reply/shared/style-types';
import type { RewriteRecord } from '@reply/shared/rewrite-types';
import {AI_LIMITS} from '@reply/shared/ai-limits';
import type {TestContext} from 'node:test';
import {memoryBucket} from './memory-bucket.ts';

type HookPoint = 'beforeFirst' | 'afterFirst' | 'beforeRun' | 'afterRun' | 'beforeBatch' | 'afterBatch';
// The VM boundary returns route JSON; tests assert the route-specific fields.
type FixtureResponse = {
 conversation:domain.Conversation;analysis:StyleRecord;judgment:JudgeRecord;revision:RewriteRecord;usage:domain.Usage;
 person:people.Person;people:people.Person[];topics:people.PersonTopic[];
 examples:domain.VoiceExample[];reading:people.ScreenshotReading;
 recentConversation:domain.RecentConversation|null;ticket:domain.TemporaryTicket;
 items:{id:string;title:string;preview:string;createdAt:number;updatedAt:number}[];next:number|null;ok:boolean;
};
export type FixtureStep = {
 query?:string; values?:SQLInputValue[];
 statements?:{query:string;values:SQLInputValue[]}[];
 value?:unknown;
};

export function peopleFixture(t:TestContext) {
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 for(const file of readdirSync(new URL('../../packages/database/migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../../packages/database/migrations/'+file,import.meta.url),'utf8'));
 const hooks:{point:HookPoint;match:(step:FixtureStep)=>boolean;action:(step:FixtureStep)=>void|Promise<void>}[]=[];
 function once(point:HookPoint,match:(step:FixtureStep)=>boolean,action:(step:FixtureStep)=>void|Promise<void>) {
  hooks.push({point,match,action});
 }
 async function fire(point:HookPoint,step:FixtureStep) {
  const index=hooks.findIndex(hook=>hook.point===point&&hook.match(step));
  if(index<0)return;
  // Consume before awaiting so another request cannot enter the same once hook.
  const [hook]=hooks.splice(index,1);
  await hook.action(step);
 }
 class Statement {
  query:string;values:SQLInputValue[];constructor(query:string,values:SQLInputValue[]=[]){this.query=query;this.values=values;}
  bind(...values:SQLInputValue[]){return new Statement(this.query,values);}
  async first(){await fire('beforeFirst',this);const value=sql.prepare(this.query).get(...this.values)||null;await fire('afterFirst',{...this,value});return value;}
  execute(){const stmt=sql.prepare(this.query);if(/^\s*SELECT\b/i.test(this.query)||/\bRETURNING\b/i.test(this.query)){return {results:stmt.all(...this.values),meta:{changes:Number(sql.prepare('SELECT changes() AS n').get()!.n)}};}return {results:[],meta:{changes:Number(stmt.run(...this.values).changes)}};}
  async all(){return this.execute();}
  async run(){await fire('beforeRun',this);const value=this.execute();await fire('afterRun',{...this,value});return value;}
 }
 const DB={prepare:(q:string)=>new Statement(q),async batch(statements:Statement[]){
  await fire('beforeBatch',{statements});
  let results:ReturnType<Statement['execute']>[];
  sql.exec('BEGIN');
  try{results=statements.map(s=>s.execute());sql.exec('COMMIT');}
  catch(e){sql.exec('ROLLBACK');throw e;}
  // A lost response after COMMIT must not attempt to roll back committed data.
  await fire('afterBatch',{statements,value:results});
  return results;
 }};
 let user:string|null='owner';const calls:unknown[][]=[];let fail=false;
 let recommendGate:((args:unknown[])=>Promise<void>)|undefined;
 class ServiceError extends Error{status:number;code:string;constructor(status:number,code:string,message:string){super(message);this.status=status;this.code=code;}}
 const bucket=memoryBucket();
 const runtimeEnv={DB,BUCKET:bucket.binding as typeof bucket.binding|undefined,OPENAI_API_KEY:'isolated-test-placeholder'};
 const deps:Record<string,unknown>={
  './runtime':{env:runtimeEnv},'./auth':{getRequestUser:async()=>user?({userId:user,displayName:'QA',email:`${user}@example.invalid`}):null},
  zod:{z},'@reply/shared/ai-limits':{AI_LIMITS},'@reply/shared/domain':domain,'./quota-sql':quota,'@reply/shared/people':people,'./ticket-sql':ticketSql,'@reply/shared/style-input':styleInput,'@reply/shared/judge-input':judgeInput,
  './ai':{ServiceError,async judgeConversation(...args:unknown[]){calls.push(args);if(fail)throw new ServiceError(502,'AI_UNAVAILABLE','fail');const parsed=judgeInput.judgeMessages(String(args[2]))!;return {status:'assessed',summary:'대화에서 책임을 비교했어요.',participants:[{side:'self',name:'나',share:0,points:0,consideration:'정당한 항의입니다.'},{side:'other',name:parsed.other,share:100,points:6,consideration:'사과는 참작했습니다.'}],factors:[{side:'other',category:'cause',severity:2,title:'늦은 약속 변경',detail:'변경을 뒤늦게 알렸습니다.',evidence:[{sender:parsed.other,quote:parsed.messages.find(m=>m.sender===parsed.other)!.text,messageIndex:0}]}],missing:['기존 약속을 확인해야 합니다.'],nextStep:'약속 변경 시점을 확인하세요.'};},async analyzeStyle(...args:unknown[]){calls.push(args);if(fail)throw new ServiceError(502,'AI_UNAVAILABLE','fail');const [,,source,target]=args;const quote=styleInput.styleTargetMessages(String(source),String(target))[0];return {summary:'요청과 가능한 시간을 구체적으로 말합니다.',observations:[{title:'일정 제안',detail:'실제 대화에 나온 일정 표현입니다.',quote}],tips:[{title:'가능한 시간 알리기',text:'가능한 일정을 구체적으로 답해보세요.'}],unknown:'짧은 대화만으로 성격은 알 수 없습니다.'};},async recommend(...args:unknown[]){calls.push(args);await recommendGate?.(args);if(fail)throw new ServiceError(502,'AI_UNAVAILABLE','fail');return {title:'약속 조율',replies:[{label:'답장',text:'금요일에 보자.',checks:[]},{label:'답장',text:'금요일에 만날까?',checks:[]},{label:'답장',text:'나는 금요일 괜찮아.',checks:[]}]};},async refine(...args:unknown[]){calls.push(args);if(fail)throw new ServiceError(502,'AI_UNAVAILABLE','fail');return {text:`다듬은 문장: ${args[4]}`};},async readScreenshot(...args:unknown[]){calls.push(args);if(fail)throw new ServiceError(502,'AI_UNAVAILABLE','fail');return {messages:[{side:'left',text:'금요일에 볼까?'}],note:''};},async checkExpression(...args:unknown[]){calls.push(args);return {checks:[]};}}
 };
 const exportCode=ts.transpileModule(readFileSync(new URL('../../packages/api/src/record-exports.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exportModule={exports:{}};
 new Function('require','module','exports',exportCode)((name:string)=>{if(!(name in deps))throw new Error('Unmocked: '+name);return deps[name];},exportModule,exportModule.exports);
 deps['./record-exports']=exportModule.exports;
 const code=ts.transpileModule(readFileSync(new URL('../../packages/api/src/server.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const loadedModule={exports:{} as {dispatch:(request:Request,parts:string[])=>Promise<FixtureResponse>;handle:(request:Request,parts:string[])=>Promise<Response>}};new Function('require','module','exports','fetch',code)((name:string)=>{if(!(name in deps))throw new Error('Unmocked: '+name);return deps[name];},loadedModule,loadedModule.exports,()=>{throw new Error('No network in tests');});
 return {sql,calls,once,bucket,storage:(enabled:boolean)=>{runtimeEnv.BUCKET=enabled?bucket.binding:undefined;},async http(path:string,method='GET',body?:unknown,headers:Record<string,string>={}){return loadedModule.exports.handle(new Request('https://qa.invalid/api/'+path,{method,headers:{...(method==='GET'?{}:{'Content-Type':'application/json'}),...headers},body:method==='GET'?undefined:JSON.stringify(body||{})}),path.split('?')[0].split('/'));},setRecommendGate:(gate?:typeof recommendGate)=>{recommendGate=gate;},user:(id:string|null)=>{user=id;},fail:(value:boolean)=>{fail=value;},async request(path:string,method='GET',body?:unknown):Promise<FixtureResponse>{return loadedModule.exports.dispatch(new Request('https://qa.invalid/api/'+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(body||{})}),path.split('?')[0].split('/'));},used:()=>Number(sql.prepare('SELECT free_used FROM accounts WHERE user_id=?').get(user)?.free_used||0)};
}
