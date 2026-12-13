"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { withRequestDeadline } from "@reply/shared/request-deadline";
export default function PaymentSuccess() {
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  const [error, setError] = useState("");
  const started = useRef(false);
  async function confirm() {
    setState("loading");
    const query = new URLSearchParams(location.search);
    try {
      await withRequestDeadline(async signal => {
      const response = await fetch("/api/billing/confirm", { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: query.get("orderId"), paymentKey: query.get("paymentKey"), amount: Number(query.get("amount")) }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "결제를 확인하지 못했어요.");
      });
      setState("done");
      history.replaceState(null, "", "/billing/success");
    } catch (err) { setError(err instanceof Error ? err.message : "결제를 확인하지 못했어요."); setState("error"); }
  }
  useEffect(() => { if (!started.current) { started.current = true; void confirm(); } }, []);
  return <main className="payment-page">{state === "loading" ? <Loader2 size={30} className="spin"/> : state === "done" ? <Check size={34}/> : null}<h1>{state === "loading" ? "결제 확인 중" : state === "done" ? "100회 충전됐어요" : "결제 확인이 필요해요"}</h1><p>{state === "done" ? "오늘 무료 횟수부터 사용하고, 이후 이용권이 차감돼요." : state === "error" ? error : "잠시만 기다려주세요."}</p>{state === "error" && <div className="payment-actions"><button className="primary" onClick={confirm}>다시 확인</button><Link className="secondary-button" href="/">돌아가기</Link></div>}{state === "done" && <Link className="primary" href="/">답장 쓰기</Link>}</main>;
}
