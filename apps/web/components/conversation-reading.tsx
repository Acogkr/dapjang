"use client";

import { useEffect, useRef } from "react";
import { parsePastedConversation } from "@reply/shared/conversation-paste";

export default function ConversationReading({ source, highlight, target }: { source: string; highlight?: string; target?: string }) {
  const parsed = parsePastedConversation(source);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlight) container.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlight]);
  return <div className="source-reading" ref={container}>
    {parsed.unassigned.length > 0 && <p className="unassigned-text">{parsed.unassigned.join("\n")}</p>}
    {parsed.messages.map((message, index) => <div className="message" data-highlighted={Boolean(highlight && (!target || message.sender === target) && message.text.includes(highlight))} key={index}>
      <div className="message-meta"><span className="speaker">{message.sender}</span>{message.timestamp && <span>{message.timestamp}</span>}</div><p>{message.text}</p>
    </div>)}
  </div>;
}
