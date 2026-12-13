"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { FREE_DAILY, TEMPORARY_CREDIT_PACKS, type TemporaryTicket, type Usage } from "@reply/shared/domain";
import { createPendingRequests, PENDING_TICKET_KEY } from "@reply/shared/pending-requests";

export default function TicketCheckout({ owner, usage, signedIn, loadingProfile, busy, onCheckout, onContinue }: {
  owner: string | null;
  usage: Usage | null;
  signedIn: boolean;
  loadingProfile: boolean;
  busy: boolean;
  onCheckout: (packId: string, requestId: string) => Promise<TemporaryTicket | null>;
  onContinue: () => void;
}) {
  const [packId, setPackId] = useState<string>(TEMPORARY_CREDIT_PACKS[0].id);
  const [ticket, setTicket] = useState<TemporaryTicket | null>(null);
  const [pending] = useState(() => createPendingRequests(() => sessionStorage, PENDING_TICKET_KEY));
  const successHeading = useRef<HTMLHeadingElement>(null);
  const pack = TEMPORARY_CREDIT_PACKS.find(item => item.id === packId)!;

  useEffect(() => { if (ticket) successHeading.current?.focus(); }, [ticket]);

  async function checkout() {
    const issued = await onCheckout(packId, await pending.id(owner || "guest", packId));
    if (issued) { pending.clear(); setTicket(issued); }
  }

  if (ticket) return <div className="ticket-success">
    <span className="dialog-eyebrow">임시 결제 완료</span>
    <h2 id="dialog-title" ref={successHeading} tabIndex={-1}><Check className="ticket-success-icon" size={24} strokeWidth={1.8} aria-hidden="true"/>{ticket.credits}회 받았어요</h2>
    <p className="ticket-demo-note">실제 청구된 금액은 없어요.</p>
    <dl className="ticket-receipt">
      <div><dt>이번에 받은 이용권</dt><dd>{ticket.credits}회</dd></div>
      <div><dt>남은 임시 이용권</dt><dd>{(usage?.temporaryCredits ?? ticket.credits).toLocaleString()}회</dd></div>
    </dl>
    <button className="primary full" onClick={onContinue}>계속 쓰기</button>
    <button className="text-button ticket-again" onClick={() => {
      setTicket(null);
      requestAnimationFrame(() => document.getElementById(`temporary-pack-${packId}`)?.focus());
    }}>금액 다시 고르기</button>
  </div>;

  return <>
    <span className="dialog-eyebrow">임시 결제</span>
    <h2 id="dialog-title">이용권 충전</h2>
    <p className="ticket-demo-note">실제 금액은 청구되지 않아요.</p>
    <fieldset className="ticket-packs" disabled={busy}>
      <legend className="field-label">충전 금액</legend>
      <div className="ticket-pack-grid">
        {TEMPORARY_CREDIT_PACKS.map(item => <label className={`ticket-pack${packId === item.id ? " is-selected" : ""}`} key={item.id}>
          <input className="sr-only" id={`temporary-pack-${item.id}`} name="temporary-credit-pack" type="radio" value={item.id} checked={packId === item.id} onChange={() => setPackId(item.id)}/>
          <span className="ticket-pack-count">{item.credits}회</span>
          <strong>{item.amount.toLocaleString()}<span>원</span></strong>
          <Check className="ticket-pack-check" size={14} aria-hidden="true"/>
        </label>)}
      </div>
    </fieldset>
    <dl className="ticket-summary">
      <div><dt>받을 임시 이용권</dt><dd>{pack.credits}회</dd></div>
      {usage && <div><dt>현재 보유</dt><dd>{usage.temporaryCredits.toLocaleString()}회</dd></div>}
    </dl>
    <p className="ticket-usage-note">매일 무료 {FREE_DAILY}회부터 사용해요.<br/>추천·다듬기·스타일 분석은 각각 1회 사용해요.</p>
    <button className="primary full" onClick={() => void checkout()} disabled={busy || loadingProfile}>
      {busy ? <><Loader2 size={17} className="spin" aria-hidden="true"/>이용권 발급 중</> : loadingProfile ? "불러오는 중" : signedIn ? "임시 결제하기" : "로그인 후 임시 결제"}
    </button>
  </>;
}
