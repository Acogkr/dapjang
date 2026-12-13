"use client";
import { useEffect } from "react";
import Link from "next/link";

export default function PaymentFailure({ canceled }: { canceled: boolean }) {
  useEffect(() => { history.replaceState(null, "", "/billing/fail"); }, []);
  return <main className="payment-page"><h1>결제가 완료되지 않았어요</h1><p>{canceled ? "결제를 취소했어요. 이용권은 충전되지 않았어요." : "다시 시도할 수 있어요."}</p><Link className="primary" href="/">돌아가기</Link></main>;
}
