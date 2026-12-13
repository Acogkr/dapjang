"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import Image from "next/image";
import AppSelect from "./app-select";
import type { ScreenshotReading } from "@reply/shared/people";

async function prepareImage(file:File) {
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)) throw new Error("JPG, PNG, WebP 사진을 선택해주세요.");
  if(file.size>12*1024*1024) throw new Error("12MB 이하의 사진을 선택해주세요.");
  const bitmap=await createImageBitmap(file);
  try {
    if(bitmap.width*bitmap.height>40000000) throw new Error("사진 크기를 줄여서 다시 선택해주세요.");
    const scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement("canvas");canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("사진을 열 수 없어요.");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const result=canvas.toDataURL("image/jpeg",.88);
    if(result.length>2700000)throw new Error("사진을 잘라서 다시 선택해주세요. 한 번에 한 장을 읽을 수 있어요.");
    return {src:result,width:canvas.width,height:canvas.height};
  }finally{bitmap.close();}
}
export default function ScreenshotImport({busy,hasDraft,onRead,onImport}:{busy:boolean;hasDraft:boolean;onRead:(image:string)=>Promise<ScreenshotReading|null>;onImport:(text:string,append:boolean,self:"나"|"__none")=>void}) {
  const [image,setImage]=useState<{src:string;width:number;height:number}|null>(null),[fileName,setFileName]=useState(""),[preparing,setPreparing]=useState(false),[error,setError]=useState("");
  const [reading,setReading]=useState<ScreenshotReading|null>(null),[mySide,setMySide]=useState(""),[names,setNames]=useState<Record<number,string>>({}),[other,setOther]=useState("상대");
  const [append,setAppend]=useState(hasDraft);const active=useRef(true),fileVersion=useRef(0);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const otherName=other.trim()&&other.trim()!=="나"?other.trim():"상대";
  function speaker(index:number) {const item=reading!.messages[index];return names[index]||(item.side==="unknown"||!mySide?"":item.side===mySide?"나":otherName);}
  const text=reading?.messages.map((item,i)=>`${speaker(i)}: ${item.text}`).join("\n")||"";
  const unassigned=reading?.messages.some((_,i)=>!speaker(i));
  const blank=reading?.messages.some(item=>!item.text.trim());
  return <div className="screenshot-import"><h2 id="dialog-title">캡처에서 대화 가져오기</h2>
    <p className="dialog-copy">읽힌 글자와 말한 사람을 확인한 뒤 추가할 수 있어요.</p>
    <label className="screenshot-upload"><ImagePlus size={20}/><span>{fileName||"사진 선택"}</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||preparing} onChange={async e=>{
      const file=e.target.files?.[0];e.target.value="";if(!file)return;const version=++fileVersion.current;setPreparing(true);setError("");setImage(null);setFileName("");setReading(null);setNames({});setMySide("");
      try {const data=await prepareImage(file);if(active.current&&version===fileVersion.current){setImage(data);setFileName(file.name);setReading(null);setNames({});setMySide("");}}
      catch(err){if(active.current)setError(err instanceof Error?err.message:"사진을 열 수 없어요.");}finally{if(active.current)setPreparing(false);}
    }}/></label>
    {!image&&<p className="small-note">JPG·PNG·WebP 한 장 · 최대 12MB</p>}
    {image&&<details className="screenshot-preview"><summary>선택한 사진 보기</summary><Image src={image.src} width={image.width} height={image.height} unoptimized alt="선택한 대화 캡처"/></details>}
    {!reading&&<div className="screenshot-read"><button className="primary" disabled={!image||busy||preparing} onClick={async()=>{setError("");const result=image ? await onRead(image.src) : null;if(result){setReading(result);setNames({});setMySide("");}}}>{busy||preparing?<><Loader2 size={16} className="spin"/>{preparing?"사진 여는 중":"글자 읽는 중"}</>:"글자 읽기 · 1회"}</button><p className="small-note">사진은 글자 읽기에만 사용해요. 답장 추천은 별도로 1회 사용해요.</p></div>}
    {reading&&<div className="screenshot-transcript">
      {reading.note&&<p className="input-hint">{reading.note}</p>}
      <div className="screenshot-speakers"><div><label className="field-label" htmlFor="screenshot-self">내 말풍선</label><AppSelect id="screenshot-self" value={mySide} onChange={v=>{setMySide(v);setNames({});}} disabled={busy} options={[{value:"",label:"위치 선택"},{value:"right",label:"오른쪽"},{value:"left",label:"왼쪽"},{value:"none",label:"내가 쓴 말 없음"}]}/></div><div><label className="field-label" htmlFor="screenshot-other">상대 이름</label><input id="screenshot-other" value={other} maxLength={40} onChange={e=>{setOther(e.target.value.replace(/[\r\n:]/g,""));setNames({});}} disabled={busy}/></div></div>
      {reading.messages.map((item,index)=><div className="screenshot-message" key={index}><label className="sr-only" htmlFor={`screenshot-speaker-${index}`}>{index+1}번째 메시지 화자</label><AppSelect id={`screenshot-speaker-${index}`} value={speaker(index)} disabled={busy} onChange={value=>setNames(current=>({...current,[index]:value}))} options={[{value:"",label:"말한 사람"},{value:"나",label:"나"},{value:otherName,label:otherName}]}/><label className="sr-only" htmlFor={`screenshot-text-${index}`}>{index+1}번째 메시지 내용</label><textarea id={`screenshot-text-${index}`} value={item.text} disabled={busy} maxLength={6000} onChange={e=>setReading(current=>current?{...current,messages:current.messages.map((m,i)=>i===index?{...m,text:e.target.value}:m)}:current)}/></div>)}
      {unassigned&&<p className="input-hint">내 말풍선 위치를 고르고, ‘말한 사람’이 비어 있는 메시지를 확인해주세요.</p>}
      {hasDraft&&<label className="screenshot-append"><input type="checkbox" checked={append} onChange={e=>setAppend(e.target.checked)} disabled={busy}/>입력한 대화 뒤에 추가</label>}
      {text.length>6000&&<p className="error">대화가 6,000자를 넘어요. 필요한 부분만 남겨주세요.</p>}
      <button className="primary full" disabled={busy||Boolean(unassigned)||Boolean(blank)||!reading.messages.length||text.length>6000} onClick={()=>onImport(text,append,reading.messages.some((_,index)=>speaker(index)==="나")?"나":"__none")}>대화에 넣기</button>
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
  </div>;
}
