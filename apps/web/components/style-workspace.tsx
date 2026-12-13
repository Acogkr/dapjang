"use client";

import { Check, CircleHelp, FileUp, Loader2, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import AppSelect from "./app-select";
import ConversationInput, { type PreparedConversation } from "./conversation-input";
import ConversationReading from "./conversation-reading";
import { FREE_DAILY, type Usage } from "@reply/shared/domain";
import { styleSpeakers, styleTargetMessages } from "@reply/shared/style-input";
import type { StyleRecord } from "@reply/shared/style-types";

export default function StyleWorkspace({ source, target, relationship, record, busy, analyzing, ready, quota, onSource, onPrepared, onTarget, onRelationship, onAnalyze, onEdit, onNew, onImport, onGuide, onReply, initialSelf }: {
  source: string; target: string; relationship: string; record: StyleRecord | null;
  busy: boolean; analyzing: boolean; ready: boolean; quota: Usage | null;
  onSource: (text: string) => void; onTarget: (value: string) => void; onRelationship: (value: string) => void;
  onPrepared: (result: PreparedConversation) => void;
  initialSelf?:string;
  onAnalyze: () => void; onEdit: () => void; onNew: () => void; onImport: () => void; onGuide: () => void; onReply: () => void;
}) {
  const [prepared, setPrepared] = useState<PreparedConversation>({ text: source, needsSelf:false });
  const [quote, setQuote] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const receivePrepared = useCallback((result: PreparedConversation) => { setPrepared(result); onPrepared(result); }, [onPrepared]);
  const speakers = styleSpeakers(prepared.text);
  const enough = !prepared.needsSelf && styleTargetMessages(prepared.text, target).join("").trim().length >= 10;
  const heading = useRef<HTMLHeadingElement>(null);
  const recordId=record?.id;
  const inputDisabled = busy || !ready;
  useEffect(() => {
    if (!recordId) return;
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({behavior:"smooth",block:"start"});
  }, [recordId]);
  return <section className={`workspace style-workspace${!record ? " is-entry" : ""}`} aria-label="상대 스타일 분석" aria-busy={analyzing || undefined}>
    {record && <div className="workspace-top"><span>{record.target}의 대화 스타일</span><div><span className="save-state"><Check size={13}/> 저장됨</span><button className="text-button" onClick={onNew} disabled={busy}><Plus size={15}/>새 대화</button></div></div>}
    <div className="columns">
      <section className={`source-panel${record ? " has-source" : ""}${sourceOpen ? " source-open" : ""}`} aria-labelledby="style-source-heading">
        <div className="panel-heading"><h2 id="style-source-heading">대화</h2>{record ? <button className="text-button" onClick={onEdit} disabled={busy}>수정</button> : <button className="copy-guide-trigger" aria-haspopup="dialog" onClick={onGuide} disabled={busy}><CircleHelp size={16}/><span>내보내기 안내</span></button>}</div>
        {record && <button className="text-button mobile-source-toggle" aria-expanded={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>{sourceOpen ? "원문 접기" : "원문 보기"}</button>}
        {record ? <div className="record-source-body"><p className="style-target-caption">분석한 상대 <strong>{record.target}</strong></p><ConversationReading source={record.source} highlight={quote} target={record.target}/>{record.rawSource && record.rawSource !== record.source && <details className="original-source"><summary>붙여넣은 원문</summary><pre>{record.rawSource}</pre></details>}</div> : <>
          <div className="entry-tools"><button className="text-button import-trigger" onClick={onImport} disabled={inputDisabled}><FileUp size={16}/><span>파일 불러오기</span></button></div>
          <ConversationInput id="style-source" value={source} onChange={onSource} onPrepared={receivePrepared} disabled={inputDisabled} initialSelf={initialSelf} placeholder={"민수: 토요일 오후 3시 어때? 장소도 미리 정해두면 좋겠어.\n나: 좋아. 강남 쪽 괜찮아?\n민수: 응, 괜찮아. 역에서 가까운 조용한 카페로 가자."}/>
          <div className="style-input-fields">
            <div><label className="field-label" htmlFor="style-target">분석할 상대</label><AppSelect id="style-target" value={target} onChange={onTarget} options={[{value:"",label:"이름 선택"},...speakers.map(name=>({value:name,label:name}))]} disabled={inputDisabled || !speakers.length} required/></div>
            <div><label className="field-label" htmlFor="style-relationship">상대와의 관계 <span>선택</span></label><AppSelect id="style-relationship" value={relationship} onChange={onRelationship} options={[{value:"",label:"선택 안 함"},...["친구","연인","가족","직장 동료","상사","거래처","기타"].map(value=>({value,label:value}))]} disabled={inputDisabled}/></div>
          </div>
          {source.trim() && !speakers.length && <p className="style-input-hint">대화에 ‘민수: 내용’처럼 이름이 있어야 상대를 고를 수 있어요.</p>}
          {target && !enough && <p className="style-input-hint">상대가 쓴 내용이 10자 이상 필요해요.</p>}
          <div className="style-submit-row"><p className="usage-note">{quota ? `오늘 무료 ${quota.freeRemaining}/${quota.dailyLimit}회${quota.credits ? ` · 이용권 ${quota.credits}회` : ""} · 임시 ${quota.temporaryCredits.toLocaleString()}회` : `하루 ${FREE_DAILY}회 무료`}<span>분석 1회 사용</span></p><button className="primary" onClick={onAnalyze} disabled={!enough || busy || !ready}>{analyzing ? <><Loader2 size={17} className="spin"/>분석 중</> : "스타일 보기"}</button></div>
        </>}
      </section>
      {record && <section className="result-panel style-report" aria-labelledby="style-report-heading">
        <div className="panel-heading"><h2 id="style-report-heading" ref={heading} tabIndex={-1}>{record.target}의 대화 스타일</h2></div>
        <p className="style-summary">{record.report.summary}</p>
        <div className="style-observations">{record.report.observations.map((item,index)=><article key={index}><h3>{item.title}</h3><p>{item.detail}</p><blockquote><button className="quote-link" aria-pressed={quote === item.quote} onClick={() => { setQuote(quote === item.quote ? "" : item.quote); setSourceOpen(true); }}>{item.quote}<span>원문에서 보기</span></button></blockquote></article>)}{!record.report.observations.length && <p className="style-empty-evidence">반복되는 특징을 짚기에는 대화가 짧아요.</p>}</div>
        <section className="style-tips" aria-labelledby="style-tips-heading"><h3 id="style-tips-heading">이렇게 답해보기</h3>{record.report.tips.map((tip,index)=><div key={index}><h4>{tip.title}</h4><p>{tip.text}</p></div>)}</section>
        <div className="style-unknown"><h3>아직 알 수 없는 점</h3><p>{record.report.unknown}</p></div>
        <div className="style-report-footer"><span>{new Date(record.createdAt).toLocaleDateString("ko-KR")} 분석</span><button className="secondary-button" onClick={onReply} disabled={busy}>이 대화로 답장 쓰기</button></div>
      </section>}
    </div>
  </section>;
}
