"use client";

import { Check, Copy, Loader2, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { textChanges } from "@reply/shared/text-changes";
import type { RewriteRecord } from "@reply/shared/rewrite-types";
import type { Usage } from "@reply/shared/domain";

export default function RewriteWorkspace({ original, feeling, tone, record, busy, ready, quota, onOriginal, onFeeling, onTone, onGenerate, onNew, onSave, edited, onEdited }: {
  original: string; feeling: string; tone: string; record: RewriteRecord | null; busy: boolean; ready: boolean; quota: Usage | null;
  onOriginal: (text: string) => void; onFeeling: (text: string) => void; onTone: (text: string) => void; onGenerate: () => void; onNew: () => void;
  onSave:(text:string)=>Promise<boolean>; edited:string; onEdited:(text:string)=>void;
}) {
  const [highlight, setHighlight] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [editing, setEditing] = useState(false);
  const recordId=record?.id;
  const inputDisabled = busy || !ready;
  useEffect(() => { if (recordId) document.getElementById("rewrite-result-heading")?.scrollIntoView({block:"start",behavior:"smooth"}); }, [recordId]);
  const parts = useMemo(() => record ? textChanges(record.original, edited) : [], [record,edited]);
  return <section className={`workspace rewrite-workspace${!record ? " is-entry" : ""}`} aria-label="문장 다듬기" aria-busy={busy || undefined}>
    {record && <div className="workspace-top"><span>문장 다듬기</span><div><span className="save-state">{edited === record.text ? <><Check size={13}/>저장됨</> : "저장 전"}</span><button className="text-button" onClick={onNew} disabled={busy}><Plus size={15}/>새 문장</button></div></div>}
    <div className="columns">
      <section className={`source-panel${record ? " rewrite-has-result" : ""}`} aria-labelledby="rewrite-source-heading"><div className="panel-heading"><h2 id="rewrite-source-heading">쓴 문장</h2></div>
        <label className="sr-only" htmlFor="rewrite-original">다듬을 문장</label><textarea id="rewrite-original" value={original} onChange={event => { onOriginal(event.target.value); setCopied(false); }} maxLength={AI_LIMITS.draftChars} disabled={inputDisabled} placeholder="오늘 시간 비워뒀는데 갑자기 미루자고 하니까 좀 그렇네. 다음엔 미리 얘기해줘."/>
        <div className="source-meta"><span>{original.length.toLocaleString()} / {AI_LIMITS.draftChars.toLocaleString()}자</span></div>
        <label className="field-label rewrite-feeling" htmlFor="rewrite-feeling">전하고 싶은 뜻 <span>선택</span></label><textarea id="rewrite-feeling" value={feeling} onChange={event => onFeeling(event.target.value)} maxLength={AI_LIMITS.feelingChars} disabled={inputDisabled} placeholder="서운한 건 전하되, 싸우고 싶지는 않아."/>
        <div className="tone-row" aria-label="다듬을 말투">{["부드럽게", "단호하게", "짧게", "정중하게"].map(item => <button type="button" key={item} className="tone" aria-pressed={tone === item} onClick={() => onTone(tone === item ? "" : item)} disabled={inputDisabled}>{item}</button>)}</div>
        <div className="rewrite-submit"><p className="usage-note">{quota ? `오늘 무료 ${quota.freeRemaining}/${quota.dailyLimit}회 · 이용권 ${(quota.credits + quota.temporaryCredits).toLocaleString()}회` : "하루 5회 무료"}<span>다듬기 1회 사용</span></p><button className="primary" disabled={busy || !ready || original.trim().length < 2} onClick={onGenerate}>{busy ? <><Loader2 className="spin" size={16}/>다듬는 중</> : "문장 다듬기"}</button></div>
      </section>
      {record && <section className="result-panel" aria-labelledby="rewrite-result-heading"><div className="panel-heading"><h2 id="rewrite-result-heading">다듬은 문장</h2><button className="text-button" aria-pressed={highlight} onClick={() => setHighlight(!highlight)}>{highlight ? "강조 끄기" : "수정 부분 보기"}</button></div>
        {editing ? <><label className="sr-only" htmlFor="rewrite-edited">다듬은 문장 수정</label><textarea id="rewrite-edited" value={edited} onChange={event => {onEdited(event.target.value);setCopied(false);}} maxLength={AI_LIMITS.draftChars} disabled={busy}/></> : <p className="rewrite-result">{parts.map((part, index) => part.changed && highlight ? <mark key={index}>{part.text}</mark> : part.text)}</p>}
        {(original !== record.original || feeling !== record.feeling || tone !== record.tone) && <p className="input-hint">조건을 바꿨어요. 다시 다듬으면 새 결과가 나와요.</p>}
        <div className="final-actions"><button className="text-button" disabled={busy} onClick={() => setEditing(!editing)}>{editing ? "미리보기" : "직접 수정"}</button>{edited !== record.text && <button className="secondary-button" disabled={busy || !edited.trim()} onClick={() => void onSave(edited)}>저장</button>}<button className="secondary-button" disabled={!edited.trim()} onClick={async () => { try { await navigator.clipboard.writeText(edited); setCopied(true); setCopyError(""); } catch { setCopyError("문장을 선택해 복사해주세요."); } }}>{copied ? <Check size={15}/> : <Copy size={15}/>}{copied ? "복사됨" : "복사"}</button></div>
        <p className="sr-only" role="status">{copied ? "문장을 복사했어요." : ""}</p>{copyError && <p className="error" role="alert">{copyError}</p>}
      </section>}
    </div>
  </section>;
}
