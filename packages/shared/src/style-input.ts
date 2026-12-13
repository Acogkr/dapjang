import { parsePastedConversation } from "./conversation-paste.ts";
export function styleMessages(source: string) { return parsePastedConversation(source).messages; }
export function styleSpeakers(source: string) {
  return [...new Set(styleMessages(source).map(message => message.sender))].filter(name => name !== "나");
}
export function styleTargetMessages(source: string, target: string) {
  return styleMessages(source).filter(message => message.sender === target).map(message => message.text);
}
