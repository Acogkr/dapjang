"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { FileUp, Loader2 } from "lucide-react";
import AppSelect from "./app-select";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { IMPORT_LIMITS, messageDay, parseConversationFiles, selectImportedText, type ImportedConversation } from "@reply/shared/conversation-import";

export default function ConversationImport({ hasDraft, onImport, onGuide }: { hasDraft: boolean; onImport: (text: string, self?: string) => void; onGuide: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  const [chats, setChats] = useState<ImportedConversation[]>([]);
  const [chatId, setChatId] = useState("");
  const [self, setSelf] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [count, setCount] = useState(20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const chat = chats.find(c => c.id === chatId);
  const chatOptions = chats.map(c => {
    const duplicates = chats.filter(other => other.title === c.title);
    if (duplicates.length === 1) return { value:c.id, label:c.title };
    const files = c.fileNames?.join(", ") || "";
    const sameFiles = duplicates.filter(other => other.fileNames?.join(", ") === files);
    return { value:c.id, label:`${c.title} · ${files}${sameFiles.length > 1 ? ` (${sameFiles.findIndex(other=>other.id===c.id)+1})` : ""}` };
  });
  const senders = chat ? [...new Set(chat.messages.map(m => m.sender))] : [];
  const dated = chat?.messages.filter(m => m.timestamp !== null) ?? [];
  const days = dated.map(m => messageDay(m.timestamp!)).sort();
  const rangeError = start && end && start > end;
  const preview = chat ? selectImportedText(chat, { self, start, end, count, maxChars: AI_LIMITS.sourceChars }) : null;
  const needsSelf = Boolean(chat && chat.format !== "text" && senders.length && !self);
  async function chooseFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    const id = ++readId.current;
    setLoading(true); setError("");
    try {
      if (files.length > IMPORT_LIMITS.files) throw new Error(`한 번에 ${IMPORT_LIMITS.files}개까지 선택할 수 있어요.`);
      if (files.some(f => f.size > IMPORT_LIMITS.fileBytes) || files.reduce((n, f) => n + f.size, 0) > IMPORT_LIMITS.totalBytes) throw new Error("파일 하나는 10MB, 합계는 30MB까지 불러올 수 있어요. 기간을 줄여 내보내주세요.");
      const imported = parseConversationFiles(await Promise.all(files.map(async f => ({ name: f.name, text: await f.text() }))));
      if (id !== readId.current) return;
      if (!imported.some(c => c.messages.length || c.rawText)) throw new Error("읽을 수 있는 텍스트 메시지가 없어요. 사진·동영상만 있는 대화는 지원하지 않아요.");
      setChats(imported); setChatId(imported[0].id); setSelf(""); setStart(""); setEnd("");
    } catch (err) { if (id === readId.current) { setChats([]); setChatId(""); setError(err instanceof Error ? err.message : "파일을 읽지 못했어요."); } }
    finally { if (id === readId.current) setLoading(false); }
  }
  return <>
    <span className="dialog-eyebrow">대화 가져오기</span>
    <h2 id="dialog-title">파일에서 대화 고르기</h2>
    <p className="import-description">파일은 업로드하지 않아요. 선택한 대화 내용만 추천·분석에 사용해요.</p>
    <input hidden tabIndex={-1} aria-hidden="true" type="file" accept=".txt,.json" multiple ref={fileInput} onChange={chooseFiles}/>
    {!chat ? <button className="import-dropzone" onClick={() => fileInput.current?.click()} disabled={loading}><FileUp size={28} strokeWidth={1.4}/><strong>{loading ? "파일 읽는 중" : "대화 파일 선택"}</strong><span>카카오톡 TXT · Instagram 메시지 JSON</span><small>ZIP은 압축을 풀어주세요 · 파일당 10MB</small></button> : <>
      <div className="import-file-row"><span>{chats.length}개 대화 불러옴</span><button className="text-button" disabled={loading} onClick={() => fileInput.current?.click()}>{loading ? <Loader2 className="spin" size={15}/> : "다른 파일 선택"}</button></div>
      <label className="field-label" htmlFor="import-chat">대화</label>
      <AppSelect id="import-chat" value={chatId} onChange={value => { setChatId(value); setSelf(""); setStart(""); setEnd(""); }} disabled={loading} options={chatOptions}/>
      {chat.format !== "text" && senders.length > 0 && <div className="import-self"><label className="field-label" htmlFor="import-self">대화 속 내 이름</label><AppSelect id="import-self" value={self} onChange={setSelf} disabled={loading} required options={[{ value: "", label: "이름 선택" }, ...senders.map(value => ({ value, label: value })), { value: "__none", label: "내가 쓴 말 없음" }]}/></div>}
      {days.length > 0 && <><div className="import-dates"><label className="field-label" htmlFor="import-start">시작일<input id="import-start" type="date" min={days[0]} max={end || days.at(-1)} value={start} onInput={e => setStart(e.currentTarget.value)} onChange={e => setStart(e.target.value)}/></label><label className="field-label" htmlFor="import-end">종료일<input id="import-end" type="date" min={start || days[0]} max={days.at(-1)} value={end} onInput={e => setEnd(e.currentTarget.value)} onChange={e => setEnd(e.target.value)}/></label></div><p className="import-range">{days[0]} ~ {days.at(-1)} · 한국 시간{dated.length < chat.messages.length ? " · 날짜 없는 메시지는 기간을 지정하면 제외돼요" : ""}</p></>}
      {chat.format !== "text" && !days.length && <p className="import-range">날짜를 인식하지 못해 기간을 고를 수 없어요. 미리보기에서 내용을 확인해주세요.</p>}
      {chat.format !== "text" && <div className="import-count"><label className="field-label" htmlFor="import-count">가져올 분량</label><AppSelect id="import-count" value={String(count)} onChange={value => setCount(Number(value))} disabled={loading} options={[20, 50, 100].map(value => ({ value: String(value), label: `최근 메시지 ${value}개` }))}/></div>}
      <div className="import-preview-heading"><label className="field-label" htmlFor="import-preview">미리보기</label><span>{preview?.text.length.toLocaleString()} / {AI_LIMITS.sourceChars.toLocaleString()}자</span></div>
      <textarea id="import-preview" className="import-preview" readOnly value={preview?.text || "선택한 기간에 텍스트 메시지가 없어요."}/>
      {chat.format !== "text" && <p className="import-range">해당 범위 {preview?.matching}개 중 최근 {preview?.included}개 선택 · 사진·동영상 파일은 가져오지 않아요.</p>}
      {preview?.clipped && <p className="import-warning">6,000자 제한에 맞춰 최근 내용만 담았어요. 긴 메시지는 일부가 생략될 수 있으니 미리보기를 확인해주세요.</p>}
      {chat.format === "text" && <p className="import-range">일반 텍스트로 읽었어요. 입력한 뒤 보낸 사람과 가져올 내용을 확인해주세요.</p>}
      {rangeError && <p className="error" role="alert">종료일을 시작일 이후로 선택해주세요.</p>}
    </>}
    {error && <p className="error import-error" role="alert">{error}</p>}
    <div className="import-footer"><button className="text-button" onClick={onGuide}>파일은 어디서 받나요?</button>{chat && <button className="primary" disabled={loading || needsSelf || !!rangeError || !preview || preview.text.trim().length < 5} onClick={() => preview && onImport(preview.text, preview.self)}>{hasDraft ? "입력 내용 바꾸기" : "대화 불러오기"}</button>}</div>
    {chat && hasDraft && <p className="import-replace-note">적용하면 현재 입력칸의 내용을 바꿔요.</p>}
  </>;
}
