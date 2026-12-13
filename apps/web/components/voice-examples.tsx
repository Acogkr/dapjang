"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { VOICE_LIMITS, type VoiceExample } from "@reply/shared/domain";

export default function VoiceExamples({initialText,onList,onSave,onDelete,onSaved}:{
  initialText:string;onList:()=>Promise<VoiceExample[]>;
  onSave:(text:string,id:string)=>Promise<VoiceExample[]>;onDelete:(id:string)=>Promise<VoiceExample[]>;onSaved:(text:string)=>void;
}) {
  const [examples,setExamples]=useState<VoiceExample[]>([]),[text,setText]=useState(initialText),[adding,setAdding]=useState(Boolean(initialText));
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [deleteId,setDeleteId]=useState<string|null>(null);
  const loadExamples=useEffectEvent(onList);
  useEffect(()=>{let active=true;loadExamples().then(items=>{if(active)setExamples(items);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  const duplicate=examples.some(item=>item.text===text.trim());
  async function save() {
    if(saving||!text.trim()||text.trim().length>VOICE_LIMITS.chars)return;
    setSaving(true);setError("");
    try {const items=await onSave(text.trim(),crypto.randomUUID());setExamples(items);setText("");setAdding(false);setNotice("말투 예시로 저장했어요.");onSaved(text.trim());}
    catch(e){setError(e instanceof Error?e.message:"저장하지 못했어요.");}finally{setSaving(false);}
  }
  async function remove() {
    if(!deleteId||saving)return;setSaving(true);setError("");
    try {setExamples(await onDelete(deleteId));setDeleteId(null);setNotice("예시를 삭제했어요.");}
    catch(e){setError(e instanceof Error?e.message:"삭제하지 못했어요.");}finally{setSaving(false);}
  }
  return <div className="voice-examples"><h2 id="dialog-title">내 말투</h2><p className="dialog-copy">다음 답장 추천에서 문장 길이와 말투를 참고해요. 예시 속 이름이나 약속 내용은 가져오지 않아요.</p>
    {loading?<p className="input-hint" role="status">예시 불러오는 중</p>:<>
      {examples.length>0&&<ul className="voice-list">{examples.map(item=><li key={item.id}><p>{item.text}</p><button className="text-button" onClick={()=>setDeleteId(item.id)} disabled={saving} aria-label={`${item.text.slice(0,16)} 예시 삭제`}>삭제</button>{deleteId===item.id&&<div className="voice-delete"><p>이 문장을 말투 예시에서 지울까요?</p><div className="dialog-actions"><button className="secondary-button" disabled={saving} onClick={()=>setDeleteId(null)}>취소</button><button className="danger-button" disabled={saving} onClick={()=>void remove()}>삭제</button></div></div>}</li>)}</ul>}
      {!examples.length&&!adding&&<p className="voice-empty">평소에 쓰는 문장을 예시로 남겨보세요.</p>}
      {adding?<form className="voice-form" onSubmit={e=>{e.preventDefault();void save();}}><label className="field-label" htmlFor="voice-example">말투로 참고할 문장</label><textarea id="voice-example" value={text} onChange={e=>{setText(e.target.value);setError("");}} maxLength={2000} disabled={saving} autoFocus placeholder="응 좋아. 시간 정해지면 알려줘."/><div className="voice-meta"><span>{text.trim().length} / {VOICE_LIMITS.chars}자</span><span>최대 {VOICE_LIMITS.examples}개</span></div>
        {text.trim().length>VOICE_LIMITS.chars&&<p className="input-warning">예시는 300자까지 저장할 수 있어요. 참고할 부분만 남겨주세요. 작성한 답장은 그대로 유지돼요.</p>}
        {duplicate&&<p className="input-hint">이미 저장한 문장이에요.</p>}
        {examples.length>=VOICE_LIMITS.examples&&!duplicate&&<p className="input-hint">저장한 예시 하나를 지우면 새 예시를 추가할 수 있어요.</p>}
        <div className="voice-form-actions"><button type="button" className="text-button" disabled={saving} onClick={()=>setAdding(false)}>취소</button><button className="primary" disabled={saving||!text.trim()||text.trim().length>VOICE_LIMITS.chars||duplicate||examples.length>=VOICE_LIMITS.examples}>{saving?"저장 중":"말투로 저장"}</button></div>
      </form>:<button className="secondary-button voice-add" disabled={saving||examples.length>=VOICE_LIMITS.examples} onClick={()=>{setAdding(true);setNotice("");}}>예시 추가</button>}
      <p className="small-note">말투 예시 저장·삭제에는 이용 횟수가 들지 않아요.</p>
    </>}
    {notice&&<p className="voice-notice" role="status">{notice}</p>}
    {error&&<div role="alert" className="error">{error}{!examples.length&&!adding&&<button className="text-button" disabled={saving||loading} onClick={async()=>{setLoading(true);setError("");try{setExamples(await onList());}catch(e){setError(e instanceof Error?e.message:"불러오지 못했어요.");}finally{setLoading(false);}}}>다시 불러오기</button>}</div>}
  </div>;
}
