import type { Metadata } from "next";
import "./globals.css";
import { clientBootstrapRecovery } from "../lib/client-bootstrap";

export const metadata: Metadata = {
  title: "답장",
  description: "대화에 맞는 답장 세 가지.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <head><script dangerouslySetInnerHTML={{ __html: clientBootstrapRecovery }} /></head>
      <body className="antialiased">{import.meta.env.DEV && <p role="status" style={{textAlign:"center",padding:"8px",background:"#f8f9fb",color:"#6d7179",fontSize:13}}>{__REPLY_DEV_LIVE__ ? "로컬 개발 · 실제 AI 호출은 사용량과 비용이 발생합니다." : "로컬 개발 · 가상 AI로 동작하며 실제 분석 결과가 아닙니다."}</p>}{children}</body>
    </html>
  );
}
