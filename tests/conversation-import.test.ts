import test from "node:test";
import assert from "node:assert/strict";
import { parseConversationFiles, selectImportedText } from "@reply/shared/conversation-import";

const base = { self: "수민", start: "", end: "", count: 20, maxChars: 6000 };
function instagram(name: string, messages: unknown[], thread_path = "inbox/friend_123") {
  return { name, text: JSON.stringify({ title: "친구", thread_path, participants: [{ name: "수민" }, { name: "지우" }], messages }) };
}
test("Instagram merges split files, sorts chronologically, deduplicates and separates conversations", () => {
  const old = { sender_name: "수민", content: "내일 볼까?", timestamp_ms: 1796000000000 };
  const recent = { sender_name: "지우", content: "좋아!", timestamp_ms: 1796086400000 };
  const chats = parseConversationFiles([
    instagram("message_1.json", [recent, old, { sender_name: "지우", photos: [{}], timestamp_ms: 1796086500000 }]),
    instagram("message_2.json", [old]),
    instagram("message_1.json", [recent], "inbox/other_456"),
  ]);
  assert.equal(chats.length, 2);
  assert.equal(chats[0].messages.length, 2);
  assert.equal(selectImportedText(chats[0], base).text, "나: 내일 볼까?\n지우: 좋아!");
});
test("Meta escaped UTF-8 names and content recover Korean without changing normal unicode", () => {
  const encoded = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));
  const file = instagram("message_1.json", [{ sender_name: encoded("수민"), content: encoded("괜찮아 🙂"), timestamp_ms: 1796000000000 }]);
  const [chat] = parseConversationFiles([file]);
  assert.equal(chat.messages[0].sender, "수민");
  assert.equal(selectImportedText(chat, base).text, "나: 괜찮아 🙂");
});
test("date ranges use Korea time, exclude undated messages and select newest messages", () => {
  const [chat] = parseConversationFiles([instagram("message_1.json", [
    { sender_name: "수민", content: "자정 전", timestamp_ms: Date.parse("2026-11-29T14:59:00Z") },
    { sender_name: "지우", content: "자정 후", timestamp_ms: Date.parse("2026-11-29T15:00:00Z") },
    { sender_name: "지우", content: "날짜 없음" },
  ])]);
  const result = selectImportedText(chat, { ...base, start: "2026-11-30", end: "2026-11-30" });
  assert.equal(result.matching, 1); assert.equal(result.text, "지우: 자정 후");
  assert.equal(selectImportedText(chat, { ...base, count: 1 }).text, "지우: 자정 후");
});
test("filtered imports retain the explicit no-self choice without reassigning the other speaker", () => {
  const [chat] = parseConversationFiles([instagram("message_1.json", [
    { sender_name: "수민", content: "내일 볼까?", timestamp_ms: Date.parse("2026-11-29T12:00:00Z") },
    { sender_name: "지우", content: "좋아, 몇 시가 편해?", timestamp_ms: Date.parse("2026-11-30T12:00:00Z") },
  ])]);
  const filtered = selectImportedText(chat, { ...base, start: "2026-11-30" });
  assert.equal(filtered.self, "__none"); assert.equal(filtered.text, "지우: 좋아, 몇 시가 편해?");
  const all = selectImportedText(chat, base); assert.equal(all.self, "나"); assert.match(all.text, /^나: 내일 볼까?/);
  const received = selectImportedText(chat, { ...base, self: "__none" });
  assert.equal(received.self, "__none"); assert.equal(received.text, "수민: 내일 볼까?\n지우: 좋아, 몇 시가 편해?");
  const [plain] = parseConversationFiles([{name:"notes.txt",text:"지우: 안녕, 내일 시간 괜찮아?"}]);
  assert.equal(selectImportedText(plain, base).self, undefined);
});
test("Kakao phone and desktop files keep senders, multiline content and dates", () => {
  const [phone, pc] = parseConversationFiles([
    { name: "phone.txt", text: "저장한 날짜: 2026년 11월 30일\n2026. 11. 29. 오후 11:59, 수민 : 내일 보자\n두 시에\n2026년 11월 30일 오전 12:01, 지우 : 좋아" },
    { name: "pc.txt", text: "친구와 카카오톡 대화\n--------------- 2026년 11월 30일 월요일 ---------------\n[수민] [오후 1:10] 내일 볼까?\n[지우] [오후 1:11] 그래\n좋아" },
  ]);
  assert.equal(phone.messages.length, 2);
  assert.equal(phone.messages[0].text, "내일 보자\n두 시에");
  assert.equal(selectImportedText(phone, { ...base, start: "2026-11-30" }).text, "지우: 좋아");
  assert.equal(selectImportedText(pc, base).text, "나: 내일 볼까?\n지우: 그래\n좋아");
});
test("import never exceeds the AI character cap and visibly signals omitted text", () => {
  const [chat] = parseConversationFiles([instagram("message_1.json", [
    { sender_name: "수민", content: "가".repeat(200), timestamp_ms: 1 },
    { sender_name: "지우", content: "나".repeat(200), timestamp_ms: 2 },
  ])]);
  const result = selectImportedText(chat, { ...base, maxChars: 100 });
  assert.equal(result.text.length, 100); assert.equal(result.clipped, true);
  assert.match(result.text, /^지우:/);
  const [text] = parseConversationFiles([{ name: "notes.txt", text: "가".repeat(200) }]);
  assert.equal(selectImportedText(text, { ...base, maxChars: 100 }).text.length, 100);
  assert.equal(selectImportedText(text, { ...base, maxChars: 100 }).clipped, true);
});
test("invalid JSON, non-message exports, unsupported files and too many files fail explicitly", () => {
  for (const text of ["{", "", " \r\n", "\uFEFF", "null", "[]", "{}", '{"messages":{}}']) {
    assert.throws(() => parseConversationFiles([{ name: "message_1.json", text }]), /message_1\.json/);
  }
  for (const file of [{ name: "archive.zip", text: "" }, { name: "message.html", text: "" }]) assert.throws(() => parseConversationFiles([file]));
  assert.throws(() => parseConversationFiles([]));
  assert.throws(() => parseConversationFiles(Array.from({ length: 21 }, (_, i) => ({ name: `${i}.txt`, text: "hello" }))));
});
test("empty conversations fail explicitly, while empty chunks of a readable thread still merge", () => {
  const readable = instagram("message_1.json", [{ sender_name: "수민", content: "읽을 수 있는 대화" }]);
  const empty = instagram("message_2.json", []);
  assert.throws(() => parseConversationFiles([empty]), /텍스트 메시지가 없어요/);
  assert.throws(() => parseConversationFiles([empty, { ...readable, text: readable.text.replace("friend_123", "other_456") }]), /텍스트 메시지가 없어요/);
  assert.throws(() => parseConversationFiles([{ name: "empty.txt", text: "\uFEFF\r\n  " }]), /텍스트 메시지가 없어요/);
  assert.equal(parseConversationFiles([empty, readable])[0].messages.length, 1);
});
test("Instagram text without a sender fails instead of silently losing content", () => {
  for (const sender_name of [undefined, null, "", " \t ", 123]) {
    assert.throws(() => parseConversationFiles([instagram("message_1.json", [
      { sender_name: "수민", content: "유효한 메시지" },
      { sender_name, content: "사라지면 안 되는 메시지" },
    ])]), /message_1\.json.*보낸 사람/);
  }
});
test("Instagram files without a usable thread ID remain separate even with identical names and participants", () => {
  for (const thread_path of [undefined, "", "   "]) {
    const chats = parseConversationFiles([0, 1].map(i => ({
      name: "message_1.json",
      text: JSON.stringify({ title: "친구", participants: [{ name: "수민" }, { name: "지우" }], thread_path, messages: [{ sender_name: "지우", content: `대화 ${i}` }] }),
    })));
    assert.equal(chats.length, 2);
    assert.equal(new Set(chats.map(c => c.id)).size, 2);
    assert.deepEqual(chats.map(c => c.fileNames), [["message_1.json"], ["message_1.json"]]);
    assert.deepEqual(chats.map(c => c.messages.map(m => m.text)), [["대화 0"], ["대화 1"]]);
  }
});
test("Instagram BOM, encoded metadata, ordinary accented Unicode and absent timestamps preserve text and self", () => {
  const encoded = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));
  const [chat] = parseConversationFiles([{
    name: "message_1.json",
    text: "\uFEFF" + JSON.stringify({ title: encoded("한국어 대화 🙂"), participants: [{ name: encoded("수민") }], messages: [
      { sender_name: encoded("수민"), content: encoded("날짜 없는 내 메시지 🙂") },
      { sender_name: "Zoë", content: "Déjà vu — 안녕 🙂", timestamp_ms: null },
    ] }),
  }]);
  assert.equal(chat.title, "한국어 대화 🙂");
  assert.deepEqual(chat.messages.map(m => m.timestamp), [null, null]);
  const result = selectImportedText(chat, base);
  assert.equal(result.text, "나: 날짜 없는 내 메시지 🙂\nZoë: Déjà vu — 안녕 🙂");
  assert.equal(result.self, "나");
  assert.equal(result.clipped, false);
  assert.equal(selectImportedText(chat, { ...base, start: "2026-11-30" }).matching, 0);
});
test("Kakao BOM and CRLF retain multiline text, inclusive Korea dates and the selected own speaker", () => {
  const [phone, pc] = parseConversationFiles([
    { name: "phone.txt", text: "\uFEFF저장한 날짜: 2026년 12월 1일\r\n2026. 11. 29. 오후 11:59, 수민 : 전날 메시지\r\n2026. 11. 30. 오전 12:00, 지우 : 자정 메시지\r\n다음 줄도 보존\r\n2026. 11. 30. 오후 12:00, 수민 : 정오 메시지\r\n2026. 12. 1. 오전 12:00, 지우 : 다음날 메시지\r\n" },
    { name: "pc.txt", text: "\uFEFF카카오톡 대화\r\n--------------- 2026년 11월 29일 일요일 ---------------\r\n[수민] [오후 11:59] 전날 메시지\r\n--------------- 2026년 11월 30일 월요일 ---------------\r\n[지우] [오전 12:00] 자정 메시지\r\n다음 줄도 보존\r\n[수민] [오후 12:00] 정오 메시지\r\n--------------- 2026년 12월 1일 화요일 ---------------\r\n[지우] [오전 12:00] 다음날 메시지\r\n" },
  ]);
  for (const chat of [phone, pc]) {
    assert.equal(chat.format, "kakao");
    assert.equal(chat.messages.length, 4);
    assert.equal(chat.messages[1].timestamp, Date.parse("2026-11-29T15:00:00Z"));
    assert.equal(chat.messages[2].timestamp, Date.parse("2026-11-30T03:00:00Z"));
    const selected = selectImportedText(chat, { ...base, start: "2026-11-30", end: "2026-11-30" });
    assert.equal(selected.matching, 2);
    assert.equal(selected.text, "지우: 자정 메시지\n다음 줄도 보존\n나: 정오 메시지");
    assert.equal(selected.self, "나");
    const received = selectImportedText(chat, { ...base, start: "2026-12-01", end: "2026-12-01" });
    assert.equal(received.text, "지우: 다음날 메시지");
    assert.equal(received.self, "__none");
  }
  const [undated] = parseConversationFiles([{ name: "undated.txt", text: "\uFEFF[수민] [오후 1:00] 날짜 없는 메시지\r\n[지우] [오후 1:01] 답장" }]);
  assert.deepEqual(undated.messages.map(m => m.timestamp), [null, null]);
  assert.equal(selectImportedText(undated, base).text, "나: 날짜 없는 메시지\n지우: 답장");
});
test("Kakao messages with an empty sender cannot become another speaker's continuation", () => {
  for (const line of ["2026. 11. 30. 오후 1:01,  : 보낸 사람 없는 메시지", "[] [오후 1:01] 보낸 사람 없는 메시지", "[  ] [오후 1:01] 보낸 사람 없는 메시지"]) {
    assert.throws(() => parseConversationFiles([{ name: "broken.txt", text: `[수민] [오후 1:00] 내 메시지\n${line}` }]), /broken\.txt.*보낸 사람/);
  }
});
test("invalid Kakao calendar dates and clocks stay undated instead of entering a different date range", () => {
  for (const dateTime of ["2026. 2. 30. 오전 1:00", "2026. 11. 30. 오전 0:15", "2026. 11. 30. 오후 13:15", "2026. 11. 30. 24:00"]) {
    const [chat] = parseConversationFiles([{ name: "dates.txt", text: `${dateTime}, 수민 : 날짜를 확인할 메시지` }]);
    assert.equal(chat.messages[0].timestamp, null, dateTime);
    assert.equal(selectImportedText(chat, base).text, "나: 날짜를 확인할 메시지");
    assert.equal(selectImportedText(chat, { ...base, start: "2026-01-01", end: "2026-12-31" }).matching, 0);
  }
});
