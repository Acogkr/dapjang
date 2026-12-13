import test from "node:test";
import assert from "node:assert/strict";
import { judgeConversation } from "@reply/api/ai";
import { judgeMessages } from "@reply/shared/judge-input";
import { AI_LIMITS } from "@reply/shared/ai-limits";

const source="서윤: 오늘 못 갈 것 같아. 미안해.\n나: 나 이미 나왔는데 왜 이제 말해?\n서윤: 아까부터 알고 있었는데 말하는 걸 미뤘어.";
const output={status:"assessed",summary:"고지를 미룬 행동과 항의 표현을 구분합니다.",selfConsideration:"이미 나와 있어 항의할 사정이 있습니다.",otherConsideration:"사과는 했습니다.",factors:[{side:"other",category:"cause",severity:2,title:"늦은 변경 고지",detail:"알고 있던 변경을 늦게 알렸습니다.",evidence:[2]},{side:"self",category:"escalation",severity:1,title:"표현의 책임",detail:"테스트용 점수 근거입니다.",evidence:[1]}],missing:["기존 약속 내용은 확인되지 않았습니다."],nextStep:"변경 사실을 안 시점과 연락 시점을 확인하세요."};
const complete=(value:unknown)=>Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(value)}]}]});
test("judging uses one bounded call and computes shares from grounded weighted factors",async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(_url,init)=>{
  calls++;const body=JSON.parse(String(init?.body));
  assert.equal(body.max_output_tokens,AI_LIMITS.judgeOutputTokens);assert.equal(body.store,false);
  assert.equal(JSON.parse(body.input).otherName,"서윤");
  assert.deepEqual(body.text.format.schema.properties.factors.items.properties.evidence.items.enum,[0,1,2]);
  return complete(output);
 };
 try{
  const result=await judgeConversation("unit-only","gpt-6-luna",source,"연인");
  assert.equal(calls,1);assert.deepEqual(result.participants.map(person=>person.points),[2,6]);
  assert.deepEqual(result.participants.map(person=>person.share),[25,75]);
  assert.equal(result.factors[0].evidence[0].quote,"아까부터 알고 있었는데 말하는 걸 미뤘어.");
 }finally{globalThis.fetch=original;}
});
test("one-sided responsibility is not artificially forced to 50:50, and insufficient evidence has no percentages",async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>complete({...output,factors:output.factors.slice(0,1)});
  assert.deepEqual((await judgeConversation("unit-only","gpt-6-luna",source,"")).participants.map(person=>person.share),[0,100]);
  globalThis.fetch=async()=>complete({...output,status:"insufficient",factors:[]});
  assert.deepEqual((await judgeConversation("unit-only","gpt-6-luna",source,"")).participants.map(person=>person.share),[null,null]);
 }finally{globalThis.fetch=original;}
});
test("another speaker, invented evidence, duplicate categories and baseless numeric judgments fail validation",async()=>{
 const original=globalThis.fetch;
 try{
  for(const factors of [[],[{...output.factors[0],evidence:[1]}],[{...output.factors[0],evidence:[99]}],[output.factors[0],output.factors[0]]]){
   globalThis.fetch=async()=>complete({...output,factors});
   await assert.rejects(judgeConversation("unit-only","gpt-6-luna",source,""),/결과 형식/);
  }
 }finally{globalThis.fetch=original;}
});
test("ambiguous identity, group chats and unlabeled context fail before a provider call",()=>{
 for(const value of ["서윤: 왜 늦었어?\n민수: 미안해.","나: 왜 늦었어?\n서윤: 미안해.\n민수: 나도 미안해.","한쪽 주장만 전달\n나: 약속이 있었어.\n서윤: 미안해."]){
  assert.equal(judgeMessages(value),null);
  assert.throws(()=>judgeConversation("unit-only","gpt-6-luna",value,""),/두 사람/);
 }
});
