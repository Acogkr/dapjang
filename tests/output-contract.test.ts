import test from "node:test";
import assert from "node:assert/strict";
import { AI_TEXT_LIMITS, recommend, refine } from "@reply/api/ai";
import { textChanges } from "@reply/shared/text-changes";
const complete = (value: unknown) => Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(value)}]}]});

test("provider and renderer enforce the same reply label and title boundaries", async () => {
  const before=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.equal(body.text.format.schema.properties.title.maxLength,AI_TEXT_LIMITS.title);
    assert.equal(body.text.format.schema.properties.replies.items.properties.label.maxLength,AI_TEXT_LIMITS.label);
    return complete({title:"가".repeat(AI_TEXT_LIMITS.title+1),replies:Array.from({length:3},()=>({label:"확인",text:"확인했어.",checks:[]}))});
  };
  try { await assert.rejects(recommend("unit-only","gpt-6-luna","내일 일정 확인 부탁해.",""),/결과 형식/); }
  finally { globalThis.fetch=before; }
});
test("standalone refinement preserves the bounded original and omits absent context", async () => {
  const before=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input),{source:"",selected:"일정은 미리 알려줘.",tone:"부드럽게"});
    assert.equal(body.max_output_tokens,300);
    return complete({text:"  일정은 미리 알려주면 좋겠어.\r\n고마워.  "});
  };
  try { assert.equal((await refine("unit-only","gpt-6-luna","","","일정은 미리 알려줘.","","부드럽게")).text,"일정은 미리 알려주면 좋겠어.\n고마워."); }
  finally { globalThis.fetch=before; }
});
test("local comparison preserves every character, including repeated words and newlines", () => {
  const samples=[['오늘은 어려워.','오늘은 조금 어려워.'],['응 응 응','응 응'],['a\n\n b','a\n\n c'],['','새 문장'],['그대로야','그대로야'],['🙂 괜찮아','🙂 좋아']];
  for(const [original,revised] of samples) assert.equal(textChanges(original,revised).map(part=>part.text).join(""),revised);
  assert.equal(textChanges("그대로야","그대로야").some(part=>part.changed),false);
  assert.ok(textChanges("오늘은 어려워.","오늘은 조금 어려워.").some(part=>part.text==='조금'&&part.changed));
});
