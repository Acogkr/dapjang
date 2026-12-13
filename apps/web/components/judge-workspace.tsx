"use client";

import { Check, CircleHelp, FileUp, Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import AppSelect from "./app-select";
import ConversationInput, { type PreparedConversation } from "./conversation-input";
import ConversationReading from "./conversation-reading";
import { judgeMessages } from "@reply/shared/judge-input";
import { JUDGE_CATEGORIES, type JudgeRecord } from "@reply/shared/judge-types";
import { FREE_DAILY, type Usage } from "@reply/shared/domain";

export default function JudgeWorkspace({ source, relationship, prepared, record, busy, analyzing, ready, quota, initialSelf, onSource, onPrepared, onRelationship, onAnalyze, onImport, onGuide, onEdit, onNew }: {
  source:string; relationship:string; prepared:PreparedConversation; record:JudgeRecord|null;
  busy:boolean; analyzing:boolean; ready:boolean; quota:Usage|null; initialSelf?:string;
  onSource:(text:string)=>void; onPrepared:(value:PreparedConversation)=>void; onRelationship:(value:string)=>void;
  onAnalyze:()=>void; onImport:()=>void; onGuide:()=>void; onEdit:()=>void; onNew:()=>void;
}) {
  const [highlight,setHighlight]=useState<{quote:string;sender:string}|null>(null);
  const [sourceOpen,setSourceOpen]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const recordId=record?.id;
  const enough=prepared.input===source&&!prepared.needsSelf&&Boolean(judgeMessages(prepared.text));
  useEffect(()=>{
    if (!recordId) return;
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({behavior:"smooth",block:"start"});
  },[recordId]);
  const report=record?.report;
  const self=report?.participants.find(person=>person.side==="self");
  const other=report?.participants.find(person=>person.side==="other");
  return <section className={`workspace style-workspace judge-workspace${!record?" is-entry":""}`} aria-label="AI 판사" aria-busy={analyzing||undefined}>
    {record&&<div className="workspace-top"><span>AI 판사</span><div><span className="save-state"><Check size={13}/>저장됨</span><button className="text-button" onClick={onNew} disabled={busy}><Plus size={15}/>새 대화</button></div></div>}
    <div className="columns">
      <section className={`source-panel${record?" has-source":""}${sourceOpen?" source-open":""}`} aria-labelledby="judge-source-heading">
        <div className="panel-heading"><h2 id="judge-source-heading">대화</h2>{record?<button className="text-button" onClick={onEdit} disabled={busy}>수정</button>:<button className="copy-guide-trigger" aria-haspopup="dialog" onClick={onGuide} disabled={busy}><CircleHelp size={16}/><span>내보내기 안내</span></button>}</div>
        {record&&<button className="text-button mobile-source-toggle" aria-expanded={sourceOpen} onClick={()=>setSourceOpen(!sourceOpen)}>{sourceOpen?"원문 접기":"원문 보기"}</button>}
        {record?<div className="record-source-body"><ConversationReading source={record.source} highlight={highlight?.quote} target={highlight?.sender}/>{record.rawSource&&record.rawSource!==record.source&&<details className="original-source"><summary>붙여넣은 원문</summary><pre>{record.rawSource}</pre></details>}</div>:<>
          <p className="judge-intro">누가, 어떤 부분에서 잘못했을까?</p>
          <div className="entry-tools"><button className="text-button import-trigger" onClick={onImport} disabled={busy||!ready}><FileUp size={16}/><span>파일 불러오기</span></button></div>
          <ConversationInput id="judge-source" value={source} onChange={onSource} onPrepared={onPrepared} initialSelf={initialSelf} disabled={busy||!ready} placeholder={"상대: 오늘 약속 못 갈 것 같아.\n나: 나 벌써 나왔는데 왜 이제 말해?\n상대: 미안해. 좀 전에 일이 생겼어."}/>
          <div className="judge-relationship"><label className="field-label" htmlFor="judge-relationship">상대와의 관계 <span>선택</span></label><AppSelect id="judge-relationship" value={relationship} onChange={onRelationship} disabled={busy||!ready} options={[{value:"",label:"선택 안 함"},...["친구","연인","가족","직장 동료","상사","거래처","기타"].map(value=>({value,label:value}))]}/></div>
          {source.trim()&&!enough&&<p className="input-hint">이름이 구분된 두 사람의 대화를 넣고, 내 이름을 선택해주세요.</p>}
          <p className="judge-caveat">입력한 대화 안에서 책임을 비교해요. 빠진 맥락이 크면 비중을 정하지 않아요.</p>
          <div className="style-submit-row"><p className="usage-note">{quota?`오늘 무료 ${quota.freeRemaining}/${quota.dailyLimit}회${quota.credits?` · 이용권 ${quota.credits}회`:""}${quota.temporaryCredits?` · 임시 ${quota.temporaryCredits}회`:""}`:`하루 ${FREE_DAILY}회 무료`}<span>판단 1회 사용</span></p><button className="primary" disabled={!enough||busy||!ready} onClick={onAnalyze}>{analyzing?<><Loader2 size={17} className="spin"/>판단 중</>:"판단 보기"}</button></div>
        </>}
      </section>
      {report&&<section className="result-panel style-report judge-report" aria-labelledby="judge-report-heading">
        <div className="panel-heading"><h2 id="judge-report-heading" ref={heading} tabIndex={-1}>AI의 판단</h2></div>
        <p className="style-summary">{report.summary}</p>
        {report.status==="assessed"&&self&&other?<div className="judge-score"><h3>대화 속 책임 비중</h3><div className="judge-score-labels"><div><span>{self.name}</span><strong>{self.share}<small>%</small></strong></div><div><span>{other.name}</span><strong>{other.share}<small>%</small></strong></div></div><div className="judge-score-bar" role="img" aria-label={`${self.name} ${self.share}%, ${other.name} ${other.share}%`}><span style={{width:`${self.share}%`}}/></div><p className="judge-score-note">제시된 대화의 책임 점수를 비교한 값이에요. 사람의 인격이나 법적 과실 비율은 아니에요.</p></div>:<div className="judge-deferred"><h3>비중 판단 유보</h3><p>양쪽 책임을 수치로 나눌 근거가 부족해요.</p></div>}
        <details className="judge-method"><summary>판단 기준과 계산</summary><p>갈등의 원인 ×3, 표현과 압박 ×2, 갈등 수습 ×1. 각 행동을 제한적(1)·분명함(2)·심각함(3)으로 평가한 가중 합의 비중이에요. 같은 행동을 중복 계산하지 않아요.</p><p>{report.participants.map(person=>`${person.name} ${person.points}점`).join(" · ")}{report.status==="insufficient"?" · 점수는 참고만 하고 비중을 계산하지 않았어요.":""}</p><p>사과·참작 사정은 별도로 보고, 정당한 항의와 피해 반응 자체를 잘못으로 계산하지 않아요.</p></details>
        <div className="style-observations judge-factors">{report.factors.map((factor,index)=><article key={index}><div className="judge-factor-meta"><span>{factor.side==="self"?"나":other?.name} · {JUDGE_CATEGORIES[factor.category].label}</span><span>{["","제한적","분명함","심각함"][factor.severity]} · {factor.severity*JUDGE_CATEGORIES[factor.category].weight}점</span></div><h3>{factor.title}</h3><p>{factor.detail}</p>{factor.evidence.map(evidence=><blockquote key={evidence.messageIndex}><button className="quote-link" aria-pressed={highlight?.quote===evidence.quote&&highlight.sender===evidence.sender} onClick={()=>{setHighlight({quote:evidence.quote,sender:evidence.sender});setSourceOpen(true);}}><span className="judge-quote-sender">{evidence.sender}</span>{evidence.quote}<span>원문에서 보기</span></button></blockquote>)}</article>)}</div>
        <section className="style-tips judge-considerations"><h3>함께 고려한 점</h3>{report.participants.map(person=><div key={person.side}><h4>{person.name}</h4><p>{person.consideration}</p></div>)}</section>
        {report.missing.length>0&&<section className="judge-missing"><h3>확인이 필요한 사실</h3><ul>{report.missing.map((item,index)=><li key={index}>{item}</li>)}</ul></section>}
        <section className="style-unknown"><h3>다음 대화에서</h3><p>{report.nextStep}</p></section>
        <div className="style-report-footer"><span>{new Date(record!.createdAt).toLocaleDateString("ko-KR")} 판단</span><span>추가 맥락에 따라 달라질 수 있어요.</span></div>
      </section>}
    </div>
  </section>;
}
