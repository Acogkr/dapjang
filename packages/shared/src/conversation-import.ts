export type ImportedMessage = { sender: string; text: string; timestamp: number | null };
export type ImportedConversation = {
  id: string; title: string; format: "instagram" | "kakao" | "text";
  messages: ImportedMessage[]; rawText?: string; fileNames?: string[];
};
export type ImportFile = { name: string; text: string };
export const IMPORT_LIMITS = { files: 20, fileBytes: 10 * 1024 * 1024, totalBytes: 30 * 1024 * 1024 };

// Some Meta archives store UTF-8 bytes as Latin-1 characters.
function metaText(value: unknown): string {
  if (typeof value !== "string") return "";
  if (!/[\u0080-\u00ff]/.test(value) || [...value].some(c => c.charCodeAt(0) > 255)) return value;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(value, c => c.charCodeAt(0))); }
  catch { return value; }
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function instagram(file: ImportFile, fileIndex: number): ImportedConversation {
  let parsed: Record<string, unknown>;
  try { parsed = object(JSON.parse(file.text.replace(/^\uFEFF/, ""))); }
  catch { throw new Error(`${file.name}: JSON 파일을 읽지 못했어요.`); }
  if (!Array.isArray(parsed.messages)) throw new Error(`${file.name}: 인스타그램 메시지 파일이 아니에요. 대화 폴더의 message_1.json 등을 선택해주세요.`);
  const participants = Array.isArray(parsed.participants) ? parsed.participants.map(p => metaText(object(p).name)).filter(Boolean).sort() : [];
  const messages: ImportedMessage[] = parsed.messages.flatMap(value => {
    const row = object(value), text = metaText(row.content).trim(), sender = metaText(row.sender_name).trim();
    if (!text) return [];
    if (!sender) throw new Error(`${file.name}: 보낸 사람이 없는 텍스트 메시지가 있어요. 원본 대화 파일을 확인해주세요.`);
    const timestamp = typeof row.timestamp_ms === "number" && Number.isFinite(row.timestamp_ms) && row.timestamp_ms > 0 && row.timestamp_ms < 8640000000000000 ? row.timestamp_ms : null;
    return [{ sender, text, timestamp }];
  });
  const title = metaText(parsed.title) || participants.join(", ") || file.name;
  const threadPath = typeof parsed.thread_path === "string" ? parsed.thread_path.trim() : "";
  // Display names cannot identify a thread. Only an archive thread path can join chunks.
  const id = threadPath ? `instagram:${threadPath}` : `instagram-file:${fileIndex}`;
  return { id, title, format: "instagram", messages };
}
function koreaTimestamp(year: string, month: string, day: string, period: string, hour: string, minute: string): number | null {
  let h = Number(hour);
  if ((period && (h < 1 || h > 12)) || (!period && h > 23) || Number(minute) > 59) return null;
  if (period) { h %= 12; if (period === "오후") h += 12; }
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${String(h).padStart(2, "0")}:${minute.padStart(2, "0")}:00+09:00`;
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return null;
  const local = new Date(value + 9 * 3600000);
  return local.getUTCFullYear() === Number(year) && local.getUTCMonth() + 1 === Number(month) && local.getUTCDate() === Number(day) ? value : null;
}
function kakaoOrText(file: ImportFile): ImportedConversation {
  const rawText = file.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const messages: ImportedMessage[] = [];
  let date: string[] | null = null;
  for (const line of rawText.split("\n")) {
    const dateOnly = line.match(/^[\s-]*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s+[월화수목금토일]요일)?[\s-]*$/);
    if (dateOnly) { date = dateOnly.slice(1, 4); continue; }
    const mobile = line.match(/^(\d{4})[.년]\s*(\d{1,2})[.월]\s*(\d{1,2})[.일]\s*(오전|오후)?\s*(\d{1,2}):(\d{2}),\s*(.*?)\s*:\s?(.*)$/);
    const desktop = line.match(/^\[([^\]\n]*)\]\s*\[(오전|오후)?\s*(\d{1,2}):(\d{2})\]\s?(.*)$/);
    const sender = (mobile?.[7] ?? desktop?.[1] ?? "").trim();
    if ((mobile || desktop) && !sender) throw new Error(`${file.name}: 보낸 사람이 없는 메시지가 있어요. 원본 대화 파일을 확인해주세요.`);
    if (mobile) {
      date = mobile.slice(1, 4);
      messages.push({ sender, text: mobile[8], timestamp: koreaTimestamp(...date as [string, string, string], mobile[4] || "", mobile[5], mobile[6]) });
    } else if (desktop) {
      messages.push({ sender, text: desktop[5], timestamp: date ? koreaTimestamp(...date as [string, string, string], desktop[2] || "", desktop[3], desktop[4]) : null });
    } else if (messages.length && !/^[-=]{5,}$/.test(line)) {
      messages[messages.length - 1].text += `\n${line}`;
    }
  }
  return { id: `text:${file.name}`, title: file.name.replace(/\.txt$/i, ""), format: messages.length ? "kakao" : "text", messages, ...(messages.length ? {} : { rawText }) };
}
export function parseConversationFiles(files: ImportFile[]): ImportedConversation[] {
  if (!files.length) throw new Error("TXT 또는 JSON 파일을 선택해주세요.");
  if (files.length > IMPORT_LIMITS.files) throw new Error(`한 번에 ${IMPORT_LIMITS.files}개까지 선택할 수 있어요.`);
  const result = new Map<string, ImportedConversation>();
  for (const [fileIndex, file] of files.entries()) {
    if (/\.zip$/i.test(file.name)) throw new Error("ZIP은 먼저 압축을 풀고, 대화 폴더의 JSON 또는 TXT 파일을 선택해주세요.");
    if (!/\.(json|txt)$/i.test(file.name)) throw new Error("TXT와 인스타그램 메시지 JSON 파일을 지원해요.");
    const chat = /\.json$/i.test(file.name) ? instagram(file, fileIndex) : kakaoOrText(file);
    chat.fileNames = [file.name];
    const old = result.get(chat.id);
    if (old && chat.format === "instagram") { old.messages.push(...chat.messages); old.fileNames!.push(file.name); }
    else if (old) throw new Error("이름이 같은 TXT 파일은 따로 불러와주세요.");
    else result.set(chat.id, chat);
  }
  for (const chat of result.values()) {
    if (!chat.messages.length && !chat.rawText) throw new Error(`${chat.title}: 읽을 수 있는 텍스트 메시지가 없어요. 사진·동영상만 있는 대화는 지원하지 않아요.`);
    if (chat.format === "instagram") {
      const seen = new Set<string>();
      chat.messages = chat.messages.filter(m => {
        if (m.timestamp === null) return true;
        const key = JSON.stringify([m.sender, m.timestamp, m.text]);
        if (seen.has(key)) return false;
        seen.add(key); return true;
      }).sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    }
  }
  return [...result.values()];
}
export function messageDay(timestamp: number): string {
  return new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10);
}
export function selectImportedText(chat: ImportedConversation, options: { self: string; start: string; end: string; count: number; maxChars: number }) {
  if (chat.rawText !== undefined) {
    const text = chat.rawText.slice(-options.maxChars);
    return { text, matching: 0, included: 0, clipped: text.length < chat.rawText.length, self: undefined };
  }
  const matching = chat.messages.filter(m => {
    if (!options.start && !options.end) return true;
    if (m.timestamp === null) return false;
    const day = messageDay(m.timestamp);
    return (!options.start || day >= options.start) && (!options.end || day <= options.end);
  });
  const latest = matching.slice(-Math.max(1, options.count));
  const lines: string[] = [];
  let length = 0, clipped = false, hasSelf = false;
  for (const message of latest.toReversed()) {
    const own = options.self !== "__none" && message.sender === options.self;
    const line = `${own ? "나" : message.sender}: ${message.text.trim()}`;
    if (length + line.length + (lines.length ? 1 : 0) > options.maxChars) {
      if (!lines.length) { lines.unshift(line.slice(0, options.maxChars)); clipped = true; hasSelf = own; }
      break;
    }
    lines.unshift(line); length += line.length + (lines.length > 1 ? 1 : 0); hasSelf ||= own;
  }
  return { text: lines.join("\n"), matching: matching.length, included: lines.length, clipped: clipped || lines.length < latest.length, self: options.self ? (hasSelf ? "나" : "__none") : undefined };
}
