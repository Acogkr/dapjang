export type ParsedMessage = { sender: string; text: string; timestamp?: string };
export type ParsedPaste = { format: "kakao" | "labeled" | "plain"; messages: ParsedMessage[]; unassigned: string[]; speakers: string[] };

export function isSelfName(name: string) { return /^(나|본인|me|self)$/i.test(name.trim()); }
const dateHeader = /^[\s-=]*(?:\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?|\d{4}년\s*\d{1,2}월\s*\d{1,2}일)(?:\s*[월화수목금토일]요일)?[\s-=]*$/;
function kakaoLine(line: string): ParsedMessage | null {
  const pc = line.match(/^\[([^\]\n]{1,40})\]\s*\[((?:오전|오후)?\s*\d{1,2}:\d{2})\]\s?(.*)$/);
  if (pc) return { sender: pc[1].trim(), timestamp: pc[2].trim(), text: pc[3] };
  const mobile = line.match(/^(\d{4}[.년]\s*\d{1,2}[.월]\s*\d{1,2}[.일]\s*(?:오전|오후)?\s*\d{1,2}:\d{2}),\s*([^:：\n]{1,40})\s*[:：]\s?(.*)$/);
  return mobile ? { sender: mobile[2].trim(), timestamp: mobile[1].trim(), text: mobile[3] } : null;
}
function labeledLine(line: string): ParsedMessage | null {
  const match = line.match(/^\s*([^:：\n]{1,40})\s*[:：]\s?(.*)$/);
  if (!match) return null;
  const sender = match[1].trim();
  if (!/^[\p{L}\p{N}\p{M}\p{So}\p{Sk}\u200d\ufe0f_.() -]+$/u.test(sender) || /^\d+$/.test(sender) || /^(https?|ftp|mailto|tel|data|오전\s*\d*|오후\s*\d*|참고|참고사항|제목|내용|결론|요약|주의|시간|날짜|장소|예시|메모|NOTE|TODO|const|let|var)$/i.test(sender)) return null;
  if (sender.length > 20 || sender.split(/\s+/).length > 3 || /(?:습니다|이에요|예요|이거야|이렇다|할 일|하고 싶은 말)$/.test(sender)) return null;
  if (/^[\t ]{2,}/.test(line) && /[{},]$/.test(match[2].trim())) return null;
  return { sender, text: match[2] };
}
/** Formatting only: preserve message order, repeated messages and multiline bodies. */
export function parsePastedConversation(raw: string): ParsedPaste {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return { format: "plain", messages: [], unassigned: [], speakers: [] };
  const lines = text.split("\n");
  let fenced = false;
  const hasKakao = lines.some(line => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return false; }
    return !fenced && Boolean(kakaoLine(line));
  });
  const messages: ParsedMessage[] = [], unassigned: string[] = [];
  fenced = false;
  for (const line of lines) {
    const fenceLine = /^\s*(```|~~~)/.test(line);
    if (hasKakao && !fenced && dateHeader.test(line)) continue;
    const message = !fenced && !fenceLine ? kakaoLine(line) || (!hasKakao ? labeledLine(line) : null) : null;
    if (message) messages.push(message);
    else if (messages.length) messages[messages.length - 1].text += `\n${line}`;
    else unassigned.push(line);
    if (fenceLine) fenced = !fenced;
  }
  for (const message of messages) message.text = message.text.trim();
  if (!messages.length) return { format: "plain", messages: [], unassigned: [text], speakers: [] };
  return { format: hasKakao ? "kakao" : "labeled", messages, unassigned: unassigned.filter(line => line.trim()), speakers: [...new Set(messages.map(message => message.sender))] };
}
export function formatPastedConversation(parsed: ParsedPaste, self: string): string {
  const chosen = parsed.speakers.includes(self) ? self : self === "__none" ? "" : parsed.speakers.find(isSelfName) || "";
  return [...parsed.unassigned, ...parsed.messages.map(message => `${message.sender === chosen ? "나" : message.sender}: ${message.text}`)].join("\n");
}
