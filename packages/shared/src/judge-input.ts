import { parsePastedConversation } from "./conversation-paste.ts";
export function judgeMessages(source: string) {
  const parsed = parsePastedConversation(source);
  const speakers = [...new Set(parsed.messages.map(message => message.sender))];
  if (parsed.unassigned.length || speakers.length !== 2 || !speakers.includes("나")) return null;
  if (speakers.some(sender => !parsed.messages.some(message => message.sender === sender && message.text.trim()))) return null;
  return { messages: parsed.messages, other: speakers.find(sender => sender !== "나")! };
}
