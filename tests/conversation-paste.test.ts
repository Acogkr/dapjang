import test from "node:test";
import assert from "node:assert/strict";
import { parsePastedConversation, formatPastedConversation } from "@reply/shared/conversation-paste";
import type { ParsedPaste } from "@reply/shared/conversation-paste";

// Timestamp encoding and the grouping of unassigned lines are unspecified.
// Compare message content separately, and join unassigned lines without trimming.
function messages(parsed: ParsedPaste) {
  return parsed.messages.map(({ sender, text }) => ({ sender, text }));
}

function assertPlain(raw: string) {
  const parsed = parsePastedConversation(raw);
  assert.equal(parsed.format, "plain");
  assert.deepEqual(parsed.messages, []);
  assert.deepEqual(parsed.speakers, []);
  assert.equal(parsed.unassigned.join("\n"), raw);
  assert.equal(formatPastedConversation(parsed, ""), raw);
}

test("empty and whitespace-only pastes have no invented messages or speakers", () => {
  for (const raw of ["", " \t\r\n\r\n", "\uFEFF"]) {
    const parsed = parsePastedConversation(raw);
    assert.equal(parsed.format, "plain");
    assert.deepEqual(parsed.messages, []);
    assert.deepEqual(parsed.speakers, []);
    assert.equal(parsed.unassigned.join("\n").trim(), "");
    assert.equal(formatPastedConversation(parsed, "").trim(), "");
  }
});

test("plain text keeps date-looking headers, blank lines and repeated paragraphs", () => {
  assertPlain([
    "오늘 기록한 메모",
    "--------------- 2026년 12월 1일 화요일 ---------------",
    "2026년 12월 2일 수요일",
    "",
    "  내일 다시 생각해 보자.",
    "  내일 다시 생각해 보자.",
    "마지막 문장",
  ].join("\n"));
  assertPlain("\n  오늘 기록한 메모\n\n마지막 문장  \n");
});

test("BOM and CRLF do not hide a Kakao sender or leak carriage returns into bodies", () => {
  const parsed = parsePastedConversation("\uFEFF[민수] [오전 10:00] 첫 줄 🙂\r\n둘째 줄\r\n[수민] [오전 10:01] 확인했어");
  assert.equal(parsed.format, "kakao");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: "첫 줄 🙂\n둘째 줄" },
    { sender: "수민", text: "확인했어" },
  ]);
  assert.deepEqual(parsed.speakers, ["민수", "수민"]);
  assert.equal(parsed.unassigned.join("\n"), "");
  assert.equal(formatPastedConversation(parsed, "수민"), "민수: 첫 줄 🙂\n둘째 줄\n나: 확인했어");
});

test("Kakao PC date headers are excluded between messages while multiline bodies survive", () => {
  const parsed = parsePastedConversation([
    "--------------- 2026년 12월 1일 화요일 ---------------",
    "[민수] [오전 10:00] 오늘은 어려워",
    "내일 다시 이야기하자",
    "--------------- 2026년 12월 2일 수요일 ---------------",
    "[수민] [오후 1:00] 좋아, 내일 보자",
  ].join("\n"));
  assert.equal(parsed.format, "kakao");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: "오늘은 어려워\n내일 다시 이야기하자" },
    { sender: "수민", text: "좋아, 내일 보자" },
  ]);
  assert.equal(parsed.unassigned.join("\n"), "");
  assert.equal(formatPastedConversation(parsed, "수민"), "민수: 오늘은 어려워\n내일 다시 이야기하자\n나: 좋아, 내일 보자");
});

test("Kakao mobile keeps colons and multiline content in pasted order rather than timestamp order", () => {
  const parsed = parsePastedConversation([
    "2026. 12. 1. 오후 1:00, 수민 : 확인: https://example.com:8443/a?at=10:00",
    "여기에서 다시 만나자",
    "2026. 12. 1. 오전 9:00, 민수 : 응: 확인했어",
  ].join("\n"));
  assert.equal(parsed.format, "kakao");
  assert.deepEqual(messages(parsed), [
    { sender: "수민", text: "확인: https://example.com:8443/a?at=10:00\n여기에서 다시 만나자" },
    { sender: "민수", text: "응: 확인했어" },
  ]);
  assert.deepEqual(parsed.speakers, ["수민", "민수"]);
  assert.equal(parsed.unassigned.join("\n"), "");
});

test("labeled messages accept delimiter spacing without splitting body colons", () => {
  const parsed = parsePastedConversation("민수:확인: a:b를 그대로 보내 줘\n나 : 답장: 알겠어");
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: "확인: a:b를 그대로 보내 줘" },
    { sender: "나", text: "답장: 알겠어" },
  ]);
  assert.deepEqual(parsed.speakers, ["민수", "나"]);
  assert.equal(parsed.unassigned.join("\n"), "");
});

test("labeled multiline messages preserve paragraph breaks and indentation", () => {
  const parsed = parsePastedConversation("민수: 첫 문단\n\n둘째 문단\n  들여쓴 문장\n나: 알겠어");
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: "첫 문단\n\n둘째 문단\n  들여쓴 문장" },
    { sender: "나", text: "알겠어" },
  ]);
  assert.equal(formatPastedConversation(parsed, "나"), "민수: 첫 문단\n\n둘째 문단\n  들여쓴 문장\n나: 알겠어");
});

test("identical consecutive messages are neither merged nor deduplicated even at the same time", () => {
  const expected = [
    { sender: "민수", text: "응" },
    { sender: "민수", text: "응" },
    { sender: "나", text: "정말?" },
    { sender: "민수", text: "응" },
  ];
  for (const format of ["kakao", "labeled"] as const) {
    const raw = expected.map(({ sender, text }) => format === "kakao"
      ? `[${sender}] [오전 10:00] ${text}`
      : `${sender}: ${text}`).join("\n");
    const parsed = parsePastedConversation(raw);
    assert.equal(parsed.format, format);
    assert.deepEqual(messages(parsed), expected);
    assert.deepEqual(parsed.speakers, ["민수", "나"]);
    assert.equal(formatPastedConversation(parsed, "나"), "민수: 응\n민수: 응\n나: 정말?\n민수: 응");
  }
});

test("group chat preserves participants and nicknames when formatted text is parsed again", () => {
  const parsed = parsePastedConversation("지영: 나는 저녁이 좋아\n123민수: 나는 점심\n수민: 둘 다 괜찮아\n지영: 그럼 저녁에 보자");
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(parsed.speakers, ["지영", "123민수", "수민"]);
  assert.deepEqual(messages(parsed), [
    { sender: "지영", text: "나는 저녁이 좋아" },
    { sender: "123민수", text: "나는 점심" },
    { sender: "수민", text: "둘 다 괜찮아" },
    { sender: "지영", text: "그럼 저녁에 보자" },
  ]);
  assert.equal(formatPastedConversation(parsed, "수민"), "지영: 나는 저녁이 좋아\n123민수: 나는 점심\n나: 둘 다 괜찮아\n지영: 그럼 저녁에 보자");

  // Preview and style analysis consume the formatter output through this parser.
  const nicknames = parsePastedConversation("[지우🌷] [오전 10:00] 내일 오후 세 시에 만나자\n[수민] [오전 10:01] 좋아");
  assert.deepEqual(messages(nicknames), [
    { sender: "지우🌷", text: "내일 오후 세 시에 만나자" },
    { sender: "수민", text: "좋아" },
  ]);
  assert.deepEqual(messages(parsePastedConversation(formatPastedConversation(nicknames, "수민"))), [
    { sender: "지우🌷", text: "내일 오후 세 시에 만나자" },
    { sender: "나", text: "좋아" },
  ]);
});

test("unattributed preamble is retained in unassigned including repeated lines", () => {
  const preamble = "붙여넣기 전 메모\n붙여넣기 전 메모";
  const parsed = parsePastedConversation(`${preamble}\n[민수] [오전 10:00] 내일 보자\n[수민] [오전 10:01] 좋아`);
  assert.equal(parsed.format, "kakao");
  assert.equal(parsed.unassigned.join("\n"), preamble);
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: "내일 보자" },
    { sender: "수민", text: "좋아" },
  ]);
  const formatted = formatPastedConversation(parsed, "수민");
  assert.ok(formatted.includes(preamble));
  assert.ok(formatted.includes("민수: 내일 보자\n나: 좋아"));
  assert.ok(formatted.indexOf(preamble) < formatted.indexOf("민수: 내일 보자"));
});

test("standalone URLs with schemes, ports and colon-bearing queries are plain text", () => {
  assertPlain([
    "https://example.com:8443/path?at=10:00",
    "http://localhost:3000/inbox?next=https://example.com",
    "ftp://files.example.com:2121/archive.txt",
  ].join("\n"));
});

test("clock times and Korean AM or PM times are not speakers", () => {
  assertPlain("10:00에 만나자\n오후 1:00 이후에 연락해 줘.\n오전 9:30까지 기다릴게.\n23:59\n12:30:45");
});

test("ordinary colon sentences do not become fabricated chat participants", () => {
  assertPlain([
    "제가 전하고 싶은 말은 이것뿐이에요: 내일 다시 이야기해요.",
    "오늘 해야 할 일: 문서 읽기",
    "결론은 이렇습니다: 서두르지 않아도 돼요.",
  ].join("\n"));
});

test("JSON and code-shaped input remain plain with keys and indentation intact", () => {
  assertPlain([
    "```json",
    "{",
    '  "sender": "민수",',
    '  "text": "이 값은 대화가 아니에요: 그대로"',
    "}",
    "```",
    "```ts",
    "const options = {",
    '  message: "콜론: 보존",',
    "  nested: { retries: 2 }",
    "};",
    "```",
  ].join("\n"));
});

test("URLs, times and ordinary colon lines remain part of a known speaker's multiline body", () => {
  const body = [
    "아래 내용을 그대로 보내 줘.",
    "https://example.com:8443/a?next=http://else.example.com",
    "10:00에 만나자",
    "오후 1:00 이후 가능해",
    "내가 말하고 싶은 건 이거야: 급하게 결정하지 말자.",
  ].join("\n");
  const parsed = parsePastedConversation(`민수: ${body}\n나: 확인했어.`);
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: body },
    { sender: "나", text: "확인했어." },
  ]);
  assert.deepEqual(parsed.speakers, ["민수", "나"]);
  assert.equal(formatPastedConversation(parsed, "나"), `민수: ${body}\n나: 확인했어.`);
});

test("code fences inside a message protect colon keys from becoming speakers", () => {
  const body = '코드 그대로야.\n```yaml\nmessage: "오류: 재시도"\nretries: 2\n  nested: true\n```';
  const parsed = parsePastedConversation(`민수: ${body}\n나: 확인`);
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(messages(parsed), [
    { sender: "민수", text: body },
    { sender: "나", text: "확인" },
  ]);
  assert.deepEqual(parsed.speakers, ["민수", "나"]);
  assert.equal(formatPastedConversation(parsed, "나"), `민수: ${body}\n나: 확인`);
});

test("an absent or unknown self selection never guesses a person from names or substrings", () => {
  const raw = "나연: 내일 가능해\nMei: 나도 가능해\n본인확인: 오후가 좋아\n수민: 그럼 오후에 보자";
  const parsed = parsePastedConversation(raw);
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(parsed.speakers, ["나연", "Mei", "본인확인", "수민"]);
  assert.deepEqual(messages(parsed), [
    { sender: "나연", text: "내일 가능해" },
    { sender: "Mei", text: "나도 가능해" },
    { sender: "본인확인", text: "오후가 좋아" },
    { sender: "수민", text: "그럼 오후에 보자" },
  ]);
  assert.equal(formatPastedConversation(parsed, ""), raw);
  assert.equal(formatPastedConversation(parsed, "없는 이름"), raw);
});

test("explicit self selection overrides an automatic alias without merging two speakers", () => {
  // The public API has no auto-self result; UI default selection needs separate QA.
  for (const self of ["나", "본인", "Me"]) {
    const parsed = parsePastedConversation(`${self}: 내가 답할게\n민수: 고마워`);
    assert.equal(parsed.format, "labeled");
    assert.deepEqual(parsed.speakers, [self, "민수"]);
    assert.deepEqual(messages(parsed), [
      { sender: self, text: "내가 답할게" },
      { sender: "민수", text: "고마워" },
    ]);
    assert.equal(formatPastedConversation(parsed, self), "나: 내가 답할게\n민수: 고마워");
    assert.equal(formatPastedConversation(parsed, "민수"), `${self}: 내가 답할게\n나: 고마워`);
    assert.equal(formatPastedConversation(parsed, "__none"), `${self}: 내가 답할게\n민수: 고마워`);
  }
});

test("formatting replaces only the exact selected sender and does not mutate parsed data", () => {
  const parsed: ParsedPaste = {
    format: "kakao",
    messages: [
      { sender: "민수", text: "민수: 이건 인용\n\n  공백 유지", timestamp: "오전 10:00" },
      { sender: "민수 팀장", text: "민수에게 전달했어", timestamp: "오전 10:01" },
      { sender: "민수", text: "응" },
      { sender: "민수", text: "응" },
    ],
    unassigned: [],
    speakers: ["민수", "민수 팀장"],
  };
  const before = structuredClone(parsed);
  assert.equal(formatPastedConversation(parsed, "민수"), "나: 민수: 이건 인용\n\n  공백 유지\n민수 팀장: 민수에게 전달했어\n나: 응\n나: 응");
  assert.deepEqual(parsed, before);
  assert.equal(formatPastedConversation(parsed, "민수 팀장"), "민수: 민수: 이건 인용\n\n  공백 유지\n나: 민수에게 전달했어\n민수: 응\n민수: 응");
  assert.deepEqual(parsed, before);
});

test("long pasted text preserves negation, repeated lines and Unicode without silent truncation", () => {
  const body = "안 된다는 뜻은 아니야 🙂 👨‍👩‍👧‍👦 e\u0301\n".repeat(240) + "오늘은 기다려 줘.";
  assert.ok(body.length > 6000);
  const raw = `지우: ${body}\n나: 알겠어, 기다릴게.`;
  const parsed = parsePastedConversation(raw);
  assert.equal(parsed.format, "labeled");
  assert.deepEqual(messages(parsed), [
    { sender: "지우", text: body },
    { sender: "나", text: "알겠어, 기다릴게." },
  ]);
  assert.deepEqual(parsed.speakers, ["지우", "나"]);
  assert.equal(parsed.unassigned.join("\n"), "");
  assert.equal(formatPastedConversation(parsed, "나"), raw);
});
