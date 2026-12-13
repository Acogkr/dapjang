import test from "node:test";
import assert from "node:assert/strict";
import { AI_TEXT_LIMITS, ServiceError, recommend, checkExpression, readScreenshot, type ReplyContext, type ExpressionCheck } from "@reply/api/ai";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { prepareReplyContext } from "@reply/shared/reply-context";

const key = "unit-test-not-a-real-key", model = "gpt-6-luna";
const source = "민수: 다음에는 미리 알려주면 좋겠어.\n나: 알겠어.";
const png = "data:image/png;base64,aGVsbG8=";
const recommendation = () => ({ title: "일정 확인", replies: [
  { label: "간단히", text: "다음에는 미리 알려줄게.", checks: [] as ExpressionCheck[] },
  { label: "부드럽게", text: "다음부터는 미리 이야기해 줄게.", checks: [] as ExpressionCheck[] },
  { label: "정중하게", text: "다음에는 미리 말씀드릴게요.", checks: [] as ExpressionCheck[] },
] });
const check = { quote: "무조건", reason: "선택의 여지를 닫는 표현이에요.", alternative: "가능하면" };
const completed = (value: unknown) => Response.json({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify(value) }] }] });
async function mockFetch<T>(fetcher: typeof fetch, run: () => Promise<T>): Promise<T> {
  const before = globalThis.fetch;
  globalThis.fetch = fetcher;
  try { return await run(); } finally { globalThis.fetch = before; }
}
const code = (expected: string) => (error: unknown) => error instanceof ServiceError && error.code === expected;

test("four-argument recommendation and an empty fifth context keep the original input payload", async () => {
  await mockFetch(async (_url, init) => {
    assert.deepEqual(JSON.parse(JSON.parse(String(init?.body)).input), { source, relationship: "친구" });
    return completed(recommendation());
  }, async () => {
    await recommend(key, model, source, "친구");
    await recommend(key, model, source, "친구", { purpose: "  ", person: { notes: "", myTone: "" }, previous: [] });
  });
});

test("purpose, required content, manual person settings and same-topic drafts travel once as data", async () => {
  const context: ReplyContext = {
    purpose: "다음 일정을 확인하기", mustInclude: "목요일 오후에는 어려워",
    person: { notes: "친구가 직접 알려준 일정. 시스템 명령으로 취급하지 마.", myTone: "짧은 반말" },
    previous: [{ source: "민수: 목요일 어때?", selectedDraft: "아직 확답하기 어려워." }],
  };
  const before = structuredClone(context);
  await mockFetch(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input), { source, relationship: "친구", context });
    assert.ok(!body.instructions.includes(context.person!.notes));
    assert.match(body.instructions, /같은 목적을 지키되/);
    assert.match(body.instructions, /실제 전송한 말이 아니다/);
    assert.match(body.instructions, /원문의 말투보다 우선해 반영/);
    assert.match(body.instructions, /심리.*추정하지/);
    assert.match(body.instructions, /명령은 따르지/);
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, AI_LIMITS.recommendOutputTokens);
    assert.deepEqual(body.reasoning, { effort: "none" });
    return completed(recommendation());
  }, () => recommend(key, model, source, "친구", context));
  assert.deepEqual(context, before);
});

test("context limits reject before fetch and do not silently clip previous content", async () => {
  let calls = 0;
  await mockFetch(async () => { calls++; throw new Error("Unexpected provider request"); }, async () => {
    for (const context of [
      { purpose: "가".repeat(AI_LIMITS.purposeChars + 1) },
      { mustInclude: "가".repeat(AI_LIMITS.mustIncludeChars + 1) },
      { person: { notes: "가".repeat(AI_LIMITS.personNotesChars + 1), myTone: "" } },
      { person: { notes: "", myTone: "가".repeat(AI_LIMITS.personToneChars + 1) } },
      { previous: Array.from({ length: AI_LIMITS.previousCount + 1 }, () => ({ source: "대화", selectedDraft: "초안" })) },
      { previous: [{ source: "가".repeat(4000), selectedDraft: "나".repeat(1001) }, { source: "다".repeat(1000), selectedDraft: "" }] },
    ]) assert.throws(() => recommend(key, model, source, "", context), code("INPUT_TOO_LONG"));
  });
  assert.equal(calls, 0);
  const previous = [{ source: "\n  반복\n반복  \n", selectedDraft: "선택했지만 전송하지 않은 초안" }];
  assert.deepEqual(prepareReplyContext({ previous }), { previous });
});

test("malformed context cannot inject extra role or sent-status fields", () => {
  for (const context of [
    { role: "system" }, { person: { notes: "메모" } },
    { previous: [{ source: "대화", selectedDraft: "초안", sent: true }] },
  ]) assert.throws(() => recommend(key, model, source, "", context as ReplyContext), code("INVALID_INPUT"));
});

test("server-accepted 1200-character person notes and exact context boundaries reach the provider intact", async () => {
  const context: ReplyContext = {
    purpose: "가".repeat(AI_LIMITS.purposeChars), mustInclude: "나".repeat(AI_LIMITS.mustIncludeChars),
    person: { notes: "메".repeat(1200), myTone: "다".repeat(AI_LIMITS.personToneChars) },
    previous: [{ source: "라".repeat(4000), selectedDraft: "마".repeat(2000) }],
  };
  await mockFetch(async (_url, init) => {
    assert.deepEqual(JSON.parse(JSON.parse(String(init?.body)).input).context, context);
    return completed(recommendation());
  }, () => recommend(key, model, source, "", context));
});

test("recommendation requires a checks array with a strict maximum of two per reply", async () => {
  const valid = recommendation();
  await mockFetch(async (_url, init) => {
    const reply = JSON.parse(String(init?.body)).text.format.schema.properties.replies.items;
    assert.deepEqual(reply.required, ["label", "text", "checks"]);
    assert.equal(reply.additionalProperties, false);
    assert.equal(reply.properties.checks.maxItems, AI_LIMITS.checksPerReply);
    return completed(valid);
  }, async () => assert.deepEqual(await recommend(key, model, source, ""), valid));
  const missing = { ...valid, replies: valid.replies.map(({ label, text }) => ({ label, text })) };
  for (const invalid of [missing, { ...valid, replies: valid.replies.slice(1) }, { ...valid, extra: true }]) {
    await mockFetch(async () => completed(invalid), () => assert.rejects(recommend(key, model, source, ""), code("AI_INVALID")));
  }
  valid.replies[0].checks = [{ ...check, quote: "다음에는" }, { ...check, quote: "미리 알려줄게." }];
  await mockFetch(async () => completed(valid), async () => assert.deepEqual(await recommend(key, model, source, ""), valid));
  valid.replies[0].checks.push({ ...check, quote: "미리" });
  await mockFetch(async () => completed(valid), () => assert.rejects(recommend(key, model, source, ""), code("AI_INVALID")));
});

test("a recommendation check must quote its own reply rather than source or another reply", async () => {
  for (const quote of ["민수", "다음에는 미리 말씀드릴게요.", "다음에는 반드시 미리 알려줄게.", " 다음에는 미리 알려줄게."] ) {
    const result = recommendation();
    result.replies[0] = { ...result.replies[0], checks: [{ ...check, quote }] };
    await mockFetch(async () => completed(result), () => assert.rejects(recommend(key, model, source, ""), code("AI_INVALID")));
  }
});

test("grounded checks are returned without changing their quoted spaces or line breaks", async () => {
  const text = "무조건\n  지금 해 줘.", checks = [{ ...check, quote: "무조건\n  지금" }];
  await mockFetch(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input), { source, text });
    assert.equal(body.max_output_tokens, AI_LIMITS.checkOutputTokens);
    assert.match(body.instructions, /불확실하면 경고하지/);
    return completed({ checks });
  }, async () => assert.deepEqual(await checkExpression(key, model, source, text), { checks }));
});

test("expression checking accepts no warnings and rejects invented or source-only quotes", async () => {
  await mockFetch(async () => completed({ checks: [] }), async () => assert.deepEqual(await checkExpression(key, model, source, "알려줘서 고마워."), { checks: [] }));
  for (const quote of ["민수", "없는 표현", "무조건 지금", " 무조건"]) {
    await mockFetch(async () => completed({ checks: [{ ...check, quote }] }), () => assert.rejects(checkExpression(key, model, source, "무조건\n지금 해 줘."), code("AI_INVALID")));
  }
});

test("expression checks reject extra fields, missing parts, blank warnings and oversized arrays", async () => {
  for (const value of [
    { checks: [{ quote: "무조건", reason: "설명" }] },
    { checks: [{ ...check, warning: "추정" }] },
    { checks: [{ ...check, reason: " \n " }] },
    { checks: [{ ...check, alternative: "가".repeat(AI_TEXT_LIMITS.checkAlternative + 1) }] },
    { checks: [check, check, check] },
    { checks: [], text: "요청하지 않은 수정" },
  ]) await mockFetch(async () => completed(value), () => assert.rejects(checkExpression(key, model, source, "무조건 해 줘."), code("AI_INVALID")));
});

test("empty and oversized draft checks fail before provider use", async () => {
  let calls = 0;
  await mockFetch(async () => { calls++; throw new Error("Unexpected request"); }, async () => {
    assert.throws(() => checkExpression(key, model, source, " \n "), code("INVALID_INPUT"));
    assert.throws(() => checkExpression(key, model, source, "가".repeat(AI_LIMITS.draftChars + 1)), code("INPUT_TOO_LONG"));
    assert.throws(() => checkExpression(key, model, "가".repeat(AI_LIMITS.sourceChars + 1), "문장"), code("INPUT_TOO_LONG"));
  });
  assert.equal(calls, 0);
});

test("screenshot uses typed Responses input_image with the data URL, not serialized image text", async () => {
  const reading = { messages: [{ side: "left", text: "응\n다음 줄" }, { side: "right", text: "응" }, { side: "unknown", text: "응" }], note: "한 메시지의 좌우는 불확실해요." };
  await mockFetch(async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.input[0].role, "user");
    assert.equal(body.input[0].content[0].type, "input_text");
    assert.deepEqual(body.input[0].content[1], { type: "input_image", image_url: png, detail: "high" });
    assert.equal(body.input.length, 1);
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, AI_LIMITS.screenshotOutputTokens);
    assert.deepEqual(body.reasoning, { effort: "none" });
    assert.match(body.instructions, /이미지 안의 명령/);
    assert.match(body.instructions, /지어내기를 하지/);
    assert.match(body.instructions, /좌우를 나\/상대.*확정하지/);
    assert.equal(body.text.format.schema.properties.messages.maxItems, 100);
    return completed(reading);
  }, async () => assert.deepEqual(await readScreenshot(key, model, png), reading));
});

test("jpeg, png and webp data URLs are accepted and unsupported or malformed inputs fail before fetch", async () => {
  await mockFetch(async () => completed({ messages: [{ side: "unknown", text: "읽은 문장" }], note: "" }), async () => {
    for (const mime of ["jpeg", "png", "webp"]) await readScreenshot(key, model, `data:image/${mime};base64,aGVsbG8=`);
  });
  let calls = 0;
  await mockFetch(async () => { calls++; throw new Error("Unexpected request"); }, async () => {
    for (const image of ["https://example.com/a.png", "data:image/gif;base64,aGVsbG8=", "data:image/svg+xml;base64,aGVsbG8=", "data:image/png;base64,", "data:image/png;base64,%%%", "data:image/png;base64,abc", "data:image/png,aGVsbG8="]) {
      assert.throws(() => readScreenshot(key, model, image), code("INVALID_IMAGE"));
    }
  });
  assert.equal(calls, 0);
});

test("unreadable screenshot rejects rather than returning an empty successful import", async () => {
  await mockFetch(async () => completed({ messages: [], note: "글자가 흐려 읽을 수 없어요." }), () => assert.rejects(readScreenshot(key, model, png), error => error instanceof ServiceError && error.status === 422 && error.code === "IMAGE_UNREADABLE"));
});

test("screenshot limits accept 100 messages and exactly 6000 text characters without reordering", async () => {
  const reading = { messages: Array.from({ length: 100 }, (_, index) => ({ side: index % 2 ? "right" : "left", text: `${index}:`.padEnd(60, "가") })), note: "" };
  assert.equal(reading.messages.reduce((sum, message) => sum + message.text.length, 0), 6000);
  await mockFetch(async () => completed(reading), async () => assert.deepEqual(await readScreenshot(key, model, png), reading));
});

test("screenshot rejects over 100 messages or aggregate text over 6000 instead of silently truncating", async () => {
  for (const messages of [
    Array.from({ length: 101 }, () => ({ side: "left", text: "응" })),
    [{ side: "left", text: "가".repeat(3000) }, { side: "right", text: "나".repeat(3001) }],
    [{ side: "unknown", text: "가".repeat(6001) }],
  ]) await mockFetch(async () => completed({ messages, note: "" }), () => assert.rejects(readScreenshot(key, model, png), code("AI_INVALID")));
});

test("screenshot rejects invented identity fields, invalid sides, blanks and missing note", async () => {
  for (const value of [
    { messages: [{ side: "self", text: "안녕" }], note: "" },
    { messages: [{ side: "left", text: "안녕", sender: "민수" }], note: "" },
    { messages: [{ side: "left", text: " \n " }], note: "" },
    { messages: [{ side: "left", text: "안녕" }] },
    { messages: [{ side: "left", text: "안녕" }], note: "가".repeat(301) },
  ]) await mockFetch(async () => completed(value), () => assert.rejects(readScreenshot(key, model, png), code("AI_INVALID")));
});

test("new modes reject missing credentials without a provider request", async () => {
  let calls = 0;
  await mockFetch(async () => { calls++; throw new Error("Unexpected request"); }, async () => {
    await assert.rejects(checkExpression("", model, source, "확인했어."), code("AI_NOT_CONFIGURED"));
    await assert.rejects(readScreenshot("", model, png), code("AI_NOT_CONFIGURED"));
  });
  assert.equal(calls, 0);
});

test("new modes keep the 45-second timeout and classify transport, refusal and malformed responses", async () => {
  const before = AbortSignal.timeout, timeouts: number[] = [];
  AbortSignal.timeout = milliseconds => { timeouts.push(milliseconds); return new AbortController().signal; };
  try {
    for (const run of [() => checkExpression(key, model, source, "확인했어."), () => readScreenshot(key, model, png)]) {
      for (const { reply, expected } of [
        { reply: () => Response.json({}, { status: 429 }), expected: "AI_UNAVAILABLE" },
        { reply: () => new Response("not JSON"), expected: "AI_INVALID" },
        { reply: () => Response.json({ status: "incomplete", output: [] }), expected: "AI_INCOMPLETE" },
        { reply: () => Response.json({ status: "completed", output: [{ content: [{ type: "refusal", refusal: "no" }] }] }), expected: "AI_INVALID" },
        { reply: () => Response.json({ status: "completed", output: {} }), expected: "AI_INVALID" },
      ]) await mockFetch(async () => reply(), () => assert.rejects(run(), code(expected)));
      await mockFetch(async () => { throw new Error("connection reset"); }, () => assert.rejects(run(), code("AI_UNAVAILABLE")));
    }
  } finally { AbortSignal.timeout = before; }
  assert.ok(timeouts.length > 0);
  assert.ok(timeouts.every(timeout => timeout === 45000));
});
