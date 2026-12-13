"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import AppSelect from "./app-select";
import type { Person, PersonTopic } from "@reply/shared/people";
import { withRequestDeadline } from "@reply/shared/request-deadline";

async function peopleApi<T>(path:string,method="GET",body?:unknown):Promise<T> {
  return withRequestDeadline(async signal=>{
  const response=await fetch(`/api/people${path}`,{method,signal,cache:"no-store",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
  const result=await response.json() as T & {error?:string};
  if(!response.ok) throw Object.assign(new Error(result.error||"사람을 불러오지 못했어요."),{status:response.status});
  return result;
  });
}
export default function PeopleBar({owner,personId,threadId,recordId,disabled,onChoose,onLogin,onError}:{
  owner:string|null;personId:string|null;threadId:string|null;recordId?:string;disabled:boolean;
  onChoose:(person:Person|null,topic:string|null)=>Promise<boolean>;onLogin:()=>void;onError:(message:string)=>void;
}) {
  const [people,setPeople]=useState<Person[]>([]);
  const [topicResult,setTopicResult]=useState<{key:string;items:PersonTopic[]}|null>(null);
  const [open,setOpen]=useState(false),[editing,setEditing]=useState<Person|null>(null),[saving,setSaving]=useState(false);
  const [name,setName]=useState(""),[relationship,setRelationship]=useState(""),[notes,setNotes]=useState(""),[myTone,setMyTone]=useState("");
  const [error,setError]=useState(""),[confirmDelete,setConfirmDelete]=useState(false);
  const nameField=useRef<HTMLInputElement>(null);
  const person=people.find(p=>p.id===personId);
  const topicKey=JSON.stringify([owner,personId,recordId]);
  const topics=topicResult?.key===topicKey?topicResult.items:[];
  const loading=Boolean(owner&&personId&&topicResult?.key!==topicKey);
  const reportError=useEffectEvent(onError);
  const clearMissingPerson=useEffectEvent(()=>onChoose(null,null));
  useEffect(()=>{
    let active=true;
    if(owner) peopleApi<{people:Person[]}>("").then(r=>{if(active)setPeople(r.people);}).catch(e=>{if(active)reportError(e.message);});
    return()=>{active=false;};
  },[owner]);
  useEffect(()=>{
    let active=true;
    if(!owner||!personId)return;
    peopleApi<{person:Person;topics:PersonTopic[]}>(`/${personId}`).then(r=>{
      if(!active)return;
      setTopicResult({key:topicKey,items:r.topics});setPeople(list=>list.some(p=>p.id===r.person.id)?list.map(p=>p.id===r.person.id?r.person:p):[r.person,...list]);
    }).catch(e=>{if(active){setTopicResult({key:topicKey,items:[]});if(e.status===404)void clearMissingPerson();else reportError(e.message);}});
    return()=>{active=false;};
  },[personId,topicKey,owner]);
  function showSettings(item:Person|null) {
    if(!owner){onLogin();return;}
    setEditing(item);setName(item?.name||"");setRelationship(item?.relationship||"");setNotes(item?.notes||"");setMyTone(item?.myTone||"");setError("");setConfirmDelete(false);setOpen(true);
  }
  async function save() {
    if(!name.trim()||saving)return;
    setSaving(true);setError("");
    try {
      const result=await peopleApi<{person:Person}>(editing?`/${editing.id}`:"",editing?"PATCH":"POST",{name,relationship,notes,myTone});
      setPeople(list=>[result.person,...list.filter(p=>p.id!==result.person.id)]);
      if(await onChoose(result.person,editing?threadId:null))setOpen(false);
    }catch(e){setError(e instanceof Error?e.message:"저장하지 못했어요.");}finally{setSaving(false);}
  }
  async function remove() {
    if(!editing||saving)return;setSaving(true);setError("");
    try {await peopleApi(`/${editing.id}`,"DELETE",{});setPeople(list=>list.filter(p=>p.id!==editing.id));await onChoose(null,null);setOpen(false);}
    catch(e){setError(e instanceof Error?e.message:"삭제하지 못했어요.");}finally{setSaving(false);}
  }
  return <div className="people-bar">
    <div className="person-row"><label className="sr-only" htmlFor="person-picker">대화 상대</label><AppSelect id="person-picker" className="person-picker" value={personId||""} onChange={id=>{
      if(id==="__add"){showSettings(null);return;}
      void onChoose(people.find(p=>p.id===id)||null,null);
    }} disabled={disabled||saving} options={[{value:"",label:"상대 선택"},...people.map(p=>({value:p.id,label:p.name})),{value:"__add",label:"＋ 사람 추가"}]}/>
    {person&&<button className="text-button" onClick={()=>showSettings(person)} disabled={disabled}>설정</button>}
    </div>
    {personId&&!recordId&&<div className="topic-row"><label className="sr-only" htmlFor="topic-picker">이어갈 이야기</label><AppSelect id="topic-picker" className="topic-picker" value={threadId||""} onChange={id=>void onChoose(person||null,id||null)} disabled={disabled||loading} options={[{value:"",label:loading?"이야기 불러오는 중":"새 이야기"},...topics.map(t=>({value:t.id,label:t.title}))]}/>{threadId&&<span>이전 대화를 참고해요</span>}</div>}
    <Dialog.Root open={open} onOpenChange={value=>{if(!saving)setOpen(value);}}><Dialog.Portal><Dialog.Overlay className="person-overlay"/><Dialog.Content className="dialog person-dialog" aria-describedby={undefined} onOpenAutoFocus={e=>{e.preventDefault();nameField.current?.focus();}}>
      <Dialog.Title>{editing?"사람 설정":"사람 추가"}</Dialog.Title><Dialog.Close asChild><button className="icon-button dialog-close" aria-label="사람 설정 닫기" disabled={saving}><X size={20}/></button></Dialog.Close>
      <form onSubmit={e=>{e.preventDefault();void save();}}>
        <label className="field-label" htmlFor="person-name">이름</label><input ref={nameField} id="person-name" value={name} onChange={e=>setName(e.target.value)} maxLength={40} required disabled={saving} placeholder="민수"/>
        <label className="field-label" htmlFor="person-relation">관계 <span>선택</span></label><AppSelect id="person-relation" value={relationship} onChange={setRelationship} disabled={saving} options={[{value:"",label:"선택 안 함"},...["친구","연인","가족","직장 동료","상사","거래처","기타"].map(v=>({value:v,label:v}))]}/>
        <details className="person-details"><summary>답장에 참고할 내용</summary><label className="field-label" htmlFor="person-notes">알려둘 내용</label><textarea id="person-notes" value={notes} onChange={e=>setNotes(e.target.value)} maxLength={1200} disabled={saving} placeholder="금요일 약속을 조율 중. 이번 주에는 저녁만 가능해."/><label className="field-label" htmlFor="person-tone">내가 쓰는 말투</label><textarea id="person-tone" value={myTone} onChange={e=>setMyTone(e.target.value)} maxLength={300} disabled={saving} placeholder="짧은 반말. 이모티콘은 쓰지 않아."/><p className="input-hint">이 사람에게 답장할 때만 참고해요. 언제든 고치거나 지울 수 있어요.</p></details>
        {error&&<p className="error" role="alert">{error}</p>}<div className="person-actions">{editing&&<button type="button" className="text-button" onClick={()=>setConfirmDelete(true)} disabled={saving}>사람 삭제</button>}<button className="primary" disabled={saving||!name.trim()}>{saving?"저장 중":"저장"}</button></div>
      </form>
      {confirmDelete&&<div className="person-delete"><p>이름과 참고 내용을 삭제할까요? 대화 기록은 남아요.</p><div className="dialog-actions"><button className="secondary-button" onClick={()=>setConfirmDelete(false)} disabled={saving}>취소</button><button className="danger-button" onClick={()=>void remove()} disabled={saving}>삭제</button></div></div>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>;
}
