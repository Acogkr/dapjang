import test from "node:test";
import assert from "node:assert/strict";
import { AI_TEXT_LIMITS, analyzeStyle } from "@reply/api/ai";
import { styleMessages, styleSpeakers, styleTargetMessages } from "@reply/shared/style-input";
import { AI_LIMITS } from "@reply/shared/ai-limits";

const source = "민수: 토요일 오후 3시 어때? 장소도 미리 정해두면 좋겠어.\n나: 좋아. 강남 쪽 괜찮아?\n민수: 응, 역에서 가까운 조용한 카페로 가자.\n지영: 나는 저녁이 편해.";
const report = {
  summary: "시간과 장소를 구체적으로 정하려는 대화가 보여요.",
  observations: [{ title: "일정을 구체적으로", detail: "만날 시간과 장소를 미리 제안해요.", quote: "토요일 오후 3시 어때? 장소도 미리 정해두면 좋겠어." }],
  tips: [{ title: "시간부터 답하기", text: "제안한 시간에 가능한지 먼저 답해보세요." }, { title: "장소 좁히기", text: "역 근처 카페 한두 곳을 제안해보세요." }],
  unknown: "다른 상황에서도 같은 말투를 쓰는지는 알 수 없어요.",
};
const providerReport = { ...report, observations: report.observations.map(item => ({ title:item.title, detail:item.detail, evidence:0 })) };
function completed(value: unknown) { return Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(value)}]}]}); }

test("speaker selection separates group participants and preserves multiline messages", () => {
  const text = "민수： 첫 줄이에요\n이어지는 줄이에요\n나: 알겠어\n지영: 내 메시지야";
  assert.deepEqual(styleSpeakers(text), ["민수","지영"]);
  assert.deepEqual(styleTargetMessages(text,"민수"), ["첫 줄이에요\n이어지는 줄이에요"]);
  assert.equal(styleMessages(text).length,3);
  assert.deepEqual(styleSpeakers("123민수: 숫자로 시작하는 이름도 있어요."), ["123민수"]);
});
test("style analysis sends context once, identifies the chosen person and uses a bounded output", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_input,init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input), { source:"[0] 민수: 토요일 오후 3시 어때? 장소도 미리 정해두면 좋겠어.\n[1] 나: 좋아. 강남 쪽 괜찮아?\n[2] 민수: 응, 역에서 가까운 조용한 카페로 가자.\n[3] 지영: 나는 저녁이 편해.", target:"민수", replySpeaker:"나", relationship:"친구" });
    assert.equal(body.max_output_tokens,AI_LIMITS.styleOutputTokens); assert.equal(body.store,false);
    assert.equal(body.text.format.strict,true); assert.deepEqual(body.reasoning,{effort:"none"});
    assert.deepEqual(body.text.format.schema.properties.observations.items.properties.evidence.enum,[0,2]);
    return completed(providerReport);
  };
  try { assert.deepEqual(await analyzeStyle("unit-only","gpt-6-luna",source,"민수","친구"),report); }
  finally { globalThis.fetch = original; }
});
test("missing target, too little target text and excessive source fail before a provider call", () => {
  assert.throws(()=>analyzeStyle("unit-only","gpt-6-luna",source,"없는 이름",""), /상대 이름/);
  assert.throws(()=>analyzeStyle("unit-only","gpt-6-luna","민수: 응\n나: 약속은 다음 주에 잡자.","민수",""), /10자/);
  assert.throws(()=>analyzeStyle("unit-only","gpt-6-luna","가".repeat(AI_LIMITS.sourceChars+1),"민수",""), /입력 내용을/);
});
test("complete style headings longer than 12 characters are preserved with matching provider limits", async () => {
  const original=globalThis.fetch;
  const titles=["서운함의 핵심을 먼저 짚기","화난 정도를 명확히 알리기"];
  const result={...providerReport,tips:providerReport.tips.map((tip,index)=>({...tip,title:titles[index]}))};
  globalThis.fetch=async(_input,init)=>{
    const schema=JSON.parse(String(init?.body)).text.format.schema;
    assert.equal(schema.properties.tips.items.properties.title.maxLength,AI_TEXT_LIMITS.styleTitle);
    assert.equal(schema.properties.observations.items.properties.title.maxLength,AI_TEXT_LIMITS.styleTitle);
    return completed(result);
  };
  try {
    assert.ok(titles.every(title=>title.length>12));
    assert.deepEqual((await analyzeStyle("unit-only","gpt-6-luna",source,"민수","")).tips.map(tip=>tip.title),titles);
  } finally {globalThis.fetch=original;}
});
test("invented message IDs and another participant's words cannot substantiate a style result", async () => {
  const original = globalThis.fetch;
  try {
    for (const evidence of [-1,1,3,99,0.5,"0"]) {
      globalThis.fetch=async()=>completed({...providerReport,observations:[{...providerReport.observations[0],evidence}]});
      await assert.rejects(analyzeStyle("unit-only","gpt-6-luna",source,"민수",""), /결과 형식/);
    }
  } finally { globalThis.fetch=original; }
});
test("the server supplies an exact bounded quote without splitting an emoji or accepting model-written text", async () => {
  const original=globalThis.fetch;
  const message="가".repeat(59)+"🙂 마지막 내용";
  globalThis.fetch=async()=>completed(providerReport);
  try {
    const result=await analyzeStyle("unit-only","gpt-6-luna",`민수: ${message}`,"민수","");
    assert.equal(result.observations[0].quote,"가".repeat(59));
    assert.ok(message.includes(result.observations[0].quote));
    globalThis.fetch=async()=>completed({...providerReport,observations:[{...providerReport.observations[0],quote:"지어낸 인용문"}]});
    await assert.rejects(analyzeStyle("unit-only","gpt-6-luna",source,"민수",""),/결과 형식/);
  } finally {globalThis.fetch=original;}
});
test("insufficient evidence can return no traits without inventing a profile", async () => {
  const original = globalThis.fetch;
  globalThis.fetch=async()=>completed({...providerReport,observations:[]});
  try {
    assert.deepEqual((await analyzeStyle("unit-only","gpt-6-luna",source,"민수","")).observations,[]);
    assert.deepEqual((await analyzeStyle("unit-only","gpt-6-luna","민수: 1234567890","민수","")).observations,[]);
  }
  finally { globalThis.fetch=original; }
});
test("incomplete and malformed analysis responses fail rather than returning a sample", async () => {
  const original = globalThis.fetch;
  try {
    for (const response of [Response.json({status:"incomplete"}),completed({...providerReport,tips:[]})]) {
      globalThis.fetch=async()=>response;
      await assert.rejects(analyzeStyle("unit-only","gpt-6-luna",source,"민수",""));
    }
  } finally { globalThis.fetch=original; }
});
