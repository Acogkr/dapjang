"use client";

import { useState } from "react";
import { FileUp } from "lucide-react";
import AppSelect from "./app-select";

export default function ConversationCopyGuide({ onImport }: { onImport: () => void }) {
  const [platform, setPlatform] = useState<"instagram" | "kakao">("instagram");
  const [device, setDevice] = useState("iphone");
  return <>
    <span className="dialog-eyebrow">대화 가져오기</span>
    <h2 id="dialog-title">앱에서 파일로 꺼내기</h2>
    <div className="copy-guide-switch" role="group" aria-label="메신저 선택">
      <button aria-pressed={platform === "instagram"} onClick={() => setPlatform("instagram")}>Instagram</button>
      <button aria-pressed={platform === "kakao"} onClick={() => setPlatform("kakao")}>카카오톡</button>
    </div>
    {platform === "instagram" ? <div className="export-guide">
      <div className="export-facts"><div><span>내보낼 때</span><strong>정보 항목 · 기간 · 형식 선택</strong></div><div><span>가져온 뒤</span><strong>대화방 · 기간 · 내 이름 선택</strong></div></div>
      <ol className="copy-guide-steps">
        <li><strong>계정 센터에서 내보내기 요청</strong><p>프로필 메뉴의 설정에서 <b>계정 센터 → 내 정보 및 권한 → 내 정보 내보내기</b>를 여세요. 일부 계정은 ‘Meta 계정’으로 표시돼요.</p></li>
        <li><strong>프로필과 필요한 정보 선택</strong><p>내보내기를 만들고 Instagram 프로필, 기기에 저장을 선택하세요. 메시지 항목과 필요한 기간을 지정하고, 파일을 가져오려면 <b>JSON 형식</b>을 선택하세요.</p></li>
        <li><strong>준비된 파일을 내려받기</strong><p>알림이 오면 다운로드하고 ZIP 압축을 푸세요. 원하는 대화 폴더의 <code>message_1.json</code> 같은 파일을 선택하면 돼요. 나뉜 파일은 함께 고를 수 있어요.</p></li>
      </ol>
      <div className="guide-caveat"><strong>특정 상대만 내보낼 수 있나요?</strong><p>내보낼 때 정보 항목과 기간을 고를 수 있어요. 특정 상대만 선택하는 기능은 공식 안내에 명시되어 있지 않아요. 파일을 받은 뒤 원하는 상대의 대화 폴더를 선택해주세요.</p></div>
      <p className="copy-guide-note">Meta는 파일 준비에 최대 30일, 준비 후 다운로드 가능 기간을 4일로 안내해요. 삭제된 정보는 포함되지 않아요.</p>
      <a className="guide-source" href="https://www.facebook.com/help/181231772500920?locale=en_GB" target="_blank" rel="noopener noreferrer">Instagram 공식 내보내기 안내</a>
    </div> : <div className="export-guide">
      <div className="export-facts"><div><span>내보낼 때</span><strong>원하는 채팅방에서 저장</strong></div><div><span>가져온 뒤</span><strong>인식된 날짜로 기간 선택</strong></div></div>
      <label className="field-label" htmlFor="guide-device">사용하는 기기</label>
      <AppSelect id="guide-device" className="guide-device" value={device} onChange={setDevice} options={[{ value: "iphone", label: "iPhone" }, { value: "android", label: "Android" }, { value: "windows", label: "Windows" }, { value: "mac", label: "Mac" }]}/>
      <ol className="copy-guide-steps">
        <li><strong>가져올 채팅방 열기</strong><p>{device === "windows" ? <>채팅방 메뉴(≡) → <b>대화 내용 → 대화 내보내기</b>. 채팅방에서 Ctrl+S로도 저장할 수 있어요.</> : device === "mac" ? <>채팅방 메뉴(≡) → <b>채팅방 설정 → 대화 내용 관리 → 대화 내용 저장</b>.</> : <>채팅방 메뉴(≡) → 설정(⚙) → <b>대화내용 내보내기</b>.</>}</p></li>
        <li><strong>텍스트 파일 저장</strong><p>{device === "iphone" ? <>‘텍스트 메시지만 보내기’로 이메일에 보내거나, ‘모든 메시지 도큐멘트로 저장하기’로 기기에 저장하세요.</> : device === "android" ? <>‘텍스트만 보내기’로 이메일에 보내거나, ‘모든 메시지 내부저장소에 저장’으로 기기에 저장하세요.</> : <>저장 위치를 정하면 TXT 파일로 저장돼요.</>} 이 앱에서는 <b>TXT 파일</b>을 선택하세요.</p></li>
      </ol>
      <div className="guide-caveat"><strong>날짜 선택과 비밀채팅</strong><p>공식 내보내기 안내에는 기간 선택 단계가 없어요. 가져온 파일의 날짜를 인식하면 여기서 범위를 좁힐 수 있어요. 비밀채팅은 복사·내보내기를 지원하지 않아요.</p></div>
      <div className="guide-source-row"><a className="guide-source" href="https://cs.kakao.com/helps_html/1073209354" target="_blank" rel="noopener noreferrer">카카오톡 공식 저장 안내</a><a className="guide-source" href="https://cs.kakao.com/helps_html/1073209682" target="_blank" rel="noopener noreferrer">비밀채팅 제한</a></div>
    </div>}
    <div className="guide-footer"><span>TXT · Instagram JSON 지원</span><button className="primary" onClick={onImport}><FileUp size={17}/>파일 불러오기</button></div>
  </>;
}
