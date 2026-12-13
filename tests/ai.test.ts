import test from "node:test";
import assert from "node:assert/strict";
import { recommend, refine } from "@reply/api/ai";
import { AI_LIMITS } from "@reply/shared/ai-limits";
const fakeKey = "test-unit-only-not-a-real-api-key";
function completed(value: unknown) {
  return Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(value)}]}]});
}
test("missing AI key fails before any provider request", async () => {
  const original = globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{calls++;return completed({});};
  try { await assert.rejects(recommend("","gpt-4.1-mini","대화 내용","친구"),/차감되지/); assert.equal(calls,0); }
  finally { globalThis.fetch=original; }
});
test("recommendation calls Responses with source and validates exactly three replies", async () => {
  const original=globalThis.fetch;
  const replies=[{label:"감사",text:"고마워!",checks:[]},{label:"일정 조율",text:"다음 주는 어때?",checks:[]},{label:"확인",text:"확인했어.",checks:[]}];
  globalThis.fetch=async(input,init)=>{
    assert.equal(input,"https://api.openai.com/v1/responses");
    const body=JSON.parse(String(init?.body));
    assert.equal(body.store,false); assert.equal(body.text.format.strict,true);
    assert.equal(body.max_output_tokens,AI_LIMITS.recommendOutputTokens);
    assert.ok(body.input.includes("내일 보자"));
    return completed({title:"약속 잡기",replies});
  };
  try { const result=await recommend(fakeKey,"gpt-4.1-mini","내일 보자","친구");assert.deepEqual(result.replies,replies); }
  finally { globalThis.fetch=original; }
});
test("feelings and direction are sent to the AI refinement prompt", async () => {
  const original=globalThis.fetch;
  globalThis.fetch=async(_input,init)=>{
    const body=JSON.parse(String(init?.body));const prompt=JSON.parse(body.input);
    assert.equal(body.max_output_tokens,300);
    assert.equal(prompt.feeling,"서운하지만 싸우고 싶지 않아");assert.equal(prompt.tone,"단호하게");assert.equal(prompt.selected,"약속은 지켜줘");
    return completed({text:"다음 약속은 꼭 지켜줬으면 해."});
  };
  try { assert.equal((await refine(fakeKey,"gpt-4.1-mini","약속 취소","친구","약속은 지켜줘","서운하지만 싸우고 싶지 않아","단호하게")).text,"다음 약속은 꼭 지켜줬으면 해."); }
  finally { globalThis.fetch=original; }
});
test("oversized context is rejected before a paid provider request", () => {
  assert.throws(()=>recommend(fakeKey,"gpt-4.1-mini","가".repeat(AI_LIMITS.sourceChars+1),"친구"),/입력 내용을/);
  assert.throws(()=>refine(fakeKey,"gpt-4.1-mini","대화","친구","가".repeat(AI_LIMITS.draftChars+1),"",""),/입력 내용을/);
  assert.throws(()=>refine(fakeKey,"gpt-4.1-mini","대화","친구","답장","가".repeat(AI_LIMITS.feelingChars+1),""),/입력 내용을/);
});
test("empty optional fields are omitted from paid input", async () => {
  const original=globalThis.fetch;
  globalThis.fetch=async(_input,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input),{source:"오늘 괜찮아?",selected:"응, 좋아."});
    return completed({text:"응, 좋아."});
  };
  try { await refine(fakeKey,"gpt-4.1-mini","오늘 괜찮아?","","응, 좋아.","",""); }
  finally { globalThis.fetch=original; }
});
test("the economy model disables internal reasoning tokens", async () => {
  const original=globalThis.fetch;
  globalThis.fetch=async(_input,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.deepEqual(body.reasoning,{effort:"none"});
    return completed({text:"확인했습니다."});
  };
  try { await refine(fakeKey,"gpt-6-luna","내용 확인 부탁해요.","","확인했습니다.","",""); }
  finally { globalThis.fetch=original; }
});
test("provider error, refusal and malformed result never return fake recommendations", async () => {
  const original=globalThis.fetch;
  try {
    for(const reply of [Response.json({}, {status:429}),completed({title:"틀린 결과",replies:[]}),Response.json({status:"incomplete",output:[]})]){
      globalThis.fetch=async()=>reply;
      await assert.rejects(recommend(fakeKey,"gpt-4.1-mini","대화 내용","친구"));
    }
  } finally {globalThis.fetch=original;}
});
