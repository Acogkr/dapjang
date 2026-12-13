"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import AppSelect from "./app-select";
import ConversationReading from "./conversation-reading";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { formatPastedConversation, isSelfName, parsePastedConversation } from "@reply/shared/conversation-paste";

export type PreparedConversation = { text: string; needsSelf: boolean; self?: string; input?: string };
export default function ConversationInput({ id, value, onChange, onPrepared, disabled, inputRef, placeholder, initialSelf }: {
  id: string; value: string; onChange: (text: string) => void; onPrepared: (result: PreparedConversation) => void;
  disabled: boolean; inputRef?: RefObject<HTMLTextAreaElement | null>; placeholder: string;
  initialSelf?:string;
}) {
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [self, setSelf] = useState("");
  const [selfSource, setSelfSource] = useState("");
  const [notice, setNotice] = useState("");
  const parsed = useMemo(() => parsePastedConversation(value), [value]);
  const explicitSelf = parsed.speakers.find(isSelfName);
  const chosen = selfSource === value && (parsed.speakers.includes(self) || self === "__none") ? self : initialSelf && (parsed.speakers.includes(initialSelf) || initialSelf === "__none") ? initialSelf : explicitSelf || "";
  const nameConflict = Boolean(chosen && chosen !== "나" && parsed.speakers.includes("나"));
  const needsSelf = parsed.messages.length > 0 && (!chosen || nameConflict);
  const text = parsed.messages.length ? formatPastedConversation(parsed, chosen) : value;
  const tooLong = text.length > AI_LIMITS.sourceChars;
  useEffect(() => { onPrepared({ text, needsSelf: needsSelf || tooLong, self:chosen, input:value }); }, [text, needsSelf, tooLong, chosen, value, onPrepared]);
  const preview = view === "preview" && Boolean(value.trim());
  return <div className="conversation-editor">
    {value.trim() && <div className="paste-toolbar"><div className="view-switch" aria-label="대화 표시 방식"><button type="button" aria-pressed={!preview} onClick={() => setView("edit")} disabled={disabled}>원문 수정</button><button type="button" aria-pressed={preview} onClick={() => setView("preview")} disabled={disabled}>정리한 대화</button></div>{parsed.messages.length > 0 && <span>{parsed.messages.length}개 메시지</span>}</div>}
    {!preview ? <><label className="sr-only" htmlFor={id}>대화 내용</label><textarea id={id} ref={inputRef} className="source-input" value={value} onChange={event => { onChange(event.target.value); setNotice(""); }} maxLength={AI_LIMITS.sourceChars} placeholder={placeholder} disabled={disabled} onPaste={event => {
      const pasted = event.clipboardData.getData("text/plain");
      const field = event.currentTarget;
      const next = value.slice(0, field.selectionStart) + pasted + value.slice(field.selectionEnd);
      if (next.length > AI_LIMITS.sourceChars) { event.preventDefault(); setNotice(`대화는 ${AI_LIMITS.sourceChars.toLocaleString()}자까지 담을 수 있어요. 범위를 줄여서 붙여넣어주세요.`); return; }
      event.preventDefault(); onChange(next); setNotice("");
      if (parsePastedConversation(next).messages.length) setView("preview");
    }}/></> : <div className="paste-preview"><ConversationReading source={text}/></div>}
    {parsed.messages.length > 0 && <div className="paste-self"><label className="field-label" htmlFor={`${id}-self`}>내 이름</label><AppSelect id={`${id}-self`} value={chosen} onChange={name => {setSelf(name);setSelfSource(value);}} disabled={disabled} options={[{ value: "", label: "누가 나인지 선택" }, ...parsed.speakers.map(name => ({ value: name, label: name })), { value: "__none", label: "내가 쓴 말 없음" }]}/>{explicitSelf && chosen === explicitSelf && <span className="self-detected">자동 인식</span>}</div>}
    {needsSelf && <p className="input-hint">{nameConflict ? "원문에 ‘나’가 이미 있어요. 내 이름을 다시 고르거나 원문의 이름을 구분해주세요." : "내 이름을 고르면 발화를 구분해서 사용할게요."}</p>}
    {parsed.messages.length > 0 && parsed.unassigned.length > 0 && <p className="input-hint">이름이 없는 내용도 원문대로 함께 담았어요. ‘원문 수정’에서 확인할 수 있어요.</p>}
    <div className="source-meta"><span>{value.length.toLocaleString()} / {AI_LIMITS.sourceChars.toLocaleString()}자</span></div>
    {(notice || tooLong) && <p className="input-warning" role="alert">{notice || "정리한 내용이 6,000자를 넘어요. 원문을 조금 줄여주세요."}</p>}
  </div>;
}
