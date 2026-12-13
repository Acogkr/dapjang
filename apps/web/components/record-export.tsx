"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import type { RecordExportInfo } from "@reply/api/record-exports";
import { withRequestDeadline } from "@reply/shared/request-deadline";

type Status = { file: RecordExportInfo | null };
async function requestExport(method: "GET" | "POST" | "DELETE", signal: AbortSignal): Promise<Status> {
  return withRequestDeadline(async requestSignal=>{
  const response = await fetch("/api/exports", {
    method, signal: requestSignal, cache: "no-store",
    headers: method === "GET" ? {} : { "Content-Type": "application/json" },
    body: method === "GET" ? undefined : "{}",
  });
  const result = await response.json() as Status & { error?: string };
  if (!response.ok) throw new Error(result.error || "파일 요청을 처리하지 못했어요.");
  return result;
  }, { signal });
}

export default function RecordExport() {
  const [file, setFile] = useState<RecordExportInfo | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const pending = new AbortController(); controller.current = pending;
    requestExport("GET", pending.signal).then(result => { if (!pending.signal.aborted) setFile(result.file); })
      .catch(() => { if (!pending.signal.aborted) setError("파일 정보를 불러오지 못했어요. 다시 만들어주세요."); })
      .finally(() => { if (!pending.signal.aborted) setBusy(false); });
    return () => controller.current?.abort();
  }, []);

  async function changeFile(method: "POST" | "DELETE") {
    if (busy) return;
    const pending = new AbortController(); controller.current?.abort(); controller.current = pending;
    setBusy(true); setError("");
    try {
      const result = await requestExport(method, pending.signal);
      if (!pending.signal.aborted) setFile(method === "DELETE" ? null : result.file);
    } catch (cause) {
      if (!pending.signal.aborted) setError(cause instanceof Error ? cause.message : "연결을 확인하고 다시 시도해주세요.");
    } finally { if (!pending.signal.aborted) setBusy(false); }
  }

  const savedAt = file ? new Date(file.createdAt).toLocaleString("ko-KR", {
    month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }) : "";

  return <section className="record-export" aria-label="기록 내보내기" aria-busy={busy}>
    <div className="record-export-heading">
      <h3>기록 내보내기</h3>
      {file && <button className="text-button record-export-delete" disabled={busy} onClick={() => void changeFile("DELETE")}>파일 삭제</button>}
    </div>
    {file ? <p className="record-export-meta"><time dateTime={new Date(file.createdAt).toISOString()}>{savedAt} 저장</time><span>JSON · {Math.max(1,Math.ceil(file.bytes / 1024))}KB</span></p>
      : <p className="record-export-description">대화와 분석을 JSON 파일로 보관해요.</p>}
    <div className={`record-export-actions${file ? " has-file" : ""}`}>
      {file && <a href="/api/exports/file" download="dapjang-records.json" className="secondary-button" aria-disabled={busy} onClick={event=>{if(busy)event.preventDefault();}}><Download size={16}/>파일 받기</a>}
      <button className="secondary-button" disabled={busy} onClick={() => void changeFile("POST")}>
        {busy && <Loader2 size={16} className="spin"/>}{busy ? "파일 확인 중" : file ? "다시 만들기" : "기록 파일 만들기"}
      </button>
    </div>
    {file && <p className="record-export-note">파일을 삭제해도 원본 기록은 남아요.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
