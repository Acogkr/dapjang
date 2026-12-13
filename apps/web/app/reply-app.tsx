"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { Check, CircleHelp, Copy, History, Loader2, ImagePlus, FileUp, Plus, Trash2, X, UserRound } from "lucide-react";
import PeopleBar from "../components/people-bar";
import VoiceExamples from "../components/voice-examples";
import { deleteVoiceWithRecovery } from "../lib/voice-client";
import ScreenshotImport from "../components/screenshot-import";
import { REPLY_PURPOSES, type Person, type ExpressionCheck, type ScreenshotReading } from "@reply/shared/people";
import AppSelect from "../components/app-select";
import ConversationCopyGuide from "../components/conversation-copy-guide";
import ConversationDoodles from "../components/conversation-doodles";
import ConversationImport from "../components/conversation-import";
import TicketCheckout from "../components/ticket-checkout";
import RecordExport from "../components/record-export";
import AppTabs from "../components/app-tabs";
import StyleWorkspace from "../components/style-workspace";
import JudgeWorkspace from "../components/judge-workspace";
import { judgeMessages } from "@reply/shared/judge-input";
import type { JudgeRecord } from "@reply/shared/judge-types";
import ConversationInput, { type PreparedConversation } from "../components/conversation-input";
import ConversationReading from "../components/conversation-reading";
import RewriteWorkspace from "../components/rewrite-workspace";
import type { RewriteRecord } from "@reply/shared/rewrite-types";
import { styleSpeakers, styleTargetMessages } from "@reply/shared/style-input";
import type { StyleRecord } from "@reply/shared/style-types";
import { FREE_DAILY } from "@reply/shared/domain";
import type { Conversation, Profile, Reply, TemporaryTicket, Usage, VoiceExample } from "@reply/shared/domain";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { createProfileSync, type ProfileSync } from "@reply/shared/profile-sync";
import { createPendingRequests, clearPendingRequestStorage } from "@reply/shared/pending-requests";
import { withRequestDeadline } from "@reply/shared/request-deadline";

type HistoryItem = { id: string; title: string; preview: string; createdAt: number; updatedAt: number };
type Feature = "reply" | "style" | "rewrite" | "judge";
const historyPath = (mode: Feature) => ({reply:"conversations",style:"styles",rewrite:"rewrites",judge:"judgments"})[mode];
class ApiError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}
async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  try { return await withRequestDeadline(async signal => {
  let response: Response;
  try { response = await fetch(`/api/${path}`, { method, signal, cache: "no-store", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError("연결을 확인하고 다시 시도해주세요.", 0, "NETWORK_ERROR"); }
  let data: { error?: string; code?: string };
  try { data = await response.json() as { error?: string; code?: string }; } catch { throw new ApiError("서버에 연결할 수 없어요.", response.status, "INVALID_RESPONSE"); }
  if (!response.ok) throw new ApiError(data.error || "요청을 처리하지 못했어요.", response.status, data.code || "SERVER_ERROR");
  return data as T;
  }); } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new ApiError(error.message, 0, "NETWORK_ERROR");
    throw error;
  }
}
const sampleSource = "상대: 오늘 약속, 다음 주로 미루면 안 될까?\n나: 이번에도? 나 오늘 일정 비워뒀는데.\n상대: 요즘 너무 정신이 없어서 그래. 이해해주면 안 돼?";
const sampleReplies: Reply[] = [
  { label: "핵심만", text: "미룰 수는 있는데, 오늘 시간 비워둔 거라 좀 서운해." },
  { label: "내 사정도", text: "바쁜 건 이해해. 나도 오늘 보려고 일정을 비워둔 거라 갑자기 미뤄져서 서운하네." },
  { label: "다음 약속까지", text: "오늘 시간 비워둔 거라 좀 서운하네. 다음 주에는 꼭 볼 수 있는 날로 다시 정하자." },
];
const loginPath = "/signin-with-chatgpt?return_to=%2F";
const tones = ["부드럽게", "단호하게", "짧게", "정중하게"];

export default function ReplyApp() {
  const [feature, setFeature] = useState<Feature>("reply");
  const [judgeSource,setJudgeSource]=useState("");
  const [judgeRelationship,setJudgeRelationship]=useState("");
  const [judgePrepared,setJudgePrepared]=useState<PreparedConversation>({text:"",needsSelf:false});
  const [judgeIdentity,setJudgeIdentity]=useState<{input:string;self:string}|null>(null);
  const [judgment,setJudgment]=useState<JudgeRecord|null>(null);
  const judgeStarted=useRef(false);
  const [workspaceActive, setWorkspaceActive] = useState(false);
  const [prepared, setPrepared] = useState<PreparedConversation>({ text: "", needsSelf:false });
  const [stylePrepared, setStylePrepared] = useState<PreparedConversation>({ text: "", needsSelf:false });
  const [sourceIdentity,setSourceIdentity] = useState<{input:string;self:string}|null>(null);
  const [styleIdentity,setStyleIdentity] = useState<{input:string;self:string}|null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [rewriteOriginal, setRewriteOriginal] = useState("");
  const [rewriteFeeling, setRewriteFeeling] = useState("");
  const [rewriteTone, setRewriteTone] = useState("");
  const [revision, setRevision] = useState<RewriteRecord | null>(null);
  const [revisionEdits, setRevisionEdits] = useState<Record<string,string>>({});
  const [draftOwner, setDraftOwner] = useState<string | null>(null);
  const [styleSource, setStyleSource] = useState("");
  const [chosenStyleTarget, setStyleTarget] = useState("");
  const [styleRelationship, setStyleRelationship] = useState("");
  const [styleRecord, setStyleRecord] = useState<StyleRecord | null>(null);
  const styleStarted = useRef(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState("");
  const [source, setSource] = useState("");
  const [relationship, setRelationship] = useState("");
  const [personId,setPersonId]=useState<string|null>(null),[threadId,setThreadId]=useState<string|null>(null);
  const [purpose,setPurpose]=useState(""),[mustInclude,setMustInclude]=useState("");
  const [reviewed,setReviewed]=useState<{text:string;checks:ExpressionCheck[]}|null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [example, setExample] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [feeling, setFeeling] = useState("");
  const [tone, setTone] = useState("");
  const [finalText, setFinalText] = useState("");
  const [busy, setBusyState] = useState<"recommend" | "refine" | "style" | "judge" | "rewrite" | "save" | "billing" | "history" | "screenshot" | "check" | "person" | "voice" | null>(null);
  const [voiceDraft,setVoiceDraft]=useState(""),[voiceSavedText,setVoiceSavedText]=useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(true);
  const [copied, setCopied] = useState(false);
  const [modal, setModal] = useState<"login" | "billing" | "account" | "delete" | "copy-guide" | "import" | "screenshot" | "voice" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMode, setHistoryMode] = useState<Feature>("reply");
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyNext, setHistoryNext] = useState<number | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyLoadId = useRef(0);
  const [historyQuery, setHistoryQuery] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const workspace = useRef<HTMLElement>(null);
  const sourceField = useRef<HTMLTextAreaElement>(null);
  const [pending] = useState(() => createPendingRequests(() => sessionStorage));
  const actionLock = useRef(false);
  const profileSync = useRef<ProfileSync | null>(null);
  function setBusy(value: typeof busy) {
    if (value) profileSync.current?.invalidate();
    else profileSync.current?.idle();
    setBusyState(value);
  }
  const replies = example ? sampleReplies : conversation?.replies ?? [];
  const currentSource = conversation?.source ?? (example ? sampleSource : source);
  const isWorking = Boolean(busy);
  // Restore the account's drafts before allowing edits; otherwise the first
  // profile response can overwrite text entered during startup.
  const entryDisabled = isWorking || !profile;
  const quota = profile?.usage;
  const styleNames = styleSpeakers(stylePrepared.text);
  const styleTarget = stylePrepared.input !== styleSource ? chosenStyleTarget : styleNames.includes(chosenStyleTarget) ? chosenStyleTarget : styleNames.length === 1 ? styleNames[0] : "";
  const conversationId = conversation?.id;
  const hasReplyDraft = Boolean(source.trim() || relationship || personId || threadId || purpose || mustInclude.trim());
  const historyMatches = historyItems.filter(item => `${item.title} ${item.preview}`.toLocaleLowerCase().includes(historyQuery.trim().toLocaleLowerCase()));

  useEffect(() => {
    document.documentElement.dataset.appReady = "true";
    return () => { delete document.documentElement.dataset.appReady; };
  }, []);

  useEffect(() => {
    if (conversationId || example) requestAnimationFrame(() => document.getElementById("result-heading")?.scrollIntoView({block:"start",behavior:"smooth"}));
  }, [conversationId,example]);
  function refreshProfile() { return profileSync.current?.refresh() ?? Promise.resolve(); }
  const applyProfile = useEffectEvent((value: Profile) => {
    setProfile(value); setProfileError("");
    const owner = value.user?.email || "guest";
    if (draftOwner === owner) return;
    if(draftOwner!==null) {
      setModal(owner==="guest"?"login":null);setHistoryOpen(false);setHistoryItems([]);setHistoryNext(null);setHistoryQuery("");setHistoryError("");setHistoryLoading(false);setDeleteId(null);historyLoadId.current++;
      setError("");setCopied(false);pending.clear();clearPendingRequestStorage(() => sessionStorage);
    }
    function readDraft(key:string) {
      try {
        const draft = JSON.parse(sessionStorage.getItem(key) || "null");
        // Only drafts from the same signed-in account or an anonymous draft may resume.
        if (draft?.owner === owner || (owner !== "guest" && draft?.owner === "guest")) return draft;
        sessionStorage.removeItem(key);
      } catch { /* optional storage */ }
      return null;
    }
    const reply = readDraft("reply.draft"), style = readDraft("reply.style-draft"), rewrite = readDraft("reply.rewrite-draft"), judge = readDraft("reply.judge-draft");
    setJudgment(null);
    setJudgeSource(typeof judge?.source==="string"?judge.source.slice(0,AI_LIMITS.sourceChars):"");
    setJudgeIdentity(typeof judge?.source==="string"&&typeof judge?.self==="string"?{input:judge.source.slice(0,AI_LIMITS.sourceChars),self:judge.self}:null);
    setJudgeRelationship(typeof judge?.relationship==="string"?judge.relationship.slice(0,40):"");
    judgeStarted.current=Boolean(judge?.source);
    setConversation(null);setStyleRecord(null);setRevision(null);setRevisionEdits({});setVoiceSavedText("");setVoiceDraft("");
    setSelected(null);setFeeling("");setTone("");setFinalText("");setExample(false);setSaved(true);
    setSource(typeof reply?.source === "string" ? reply.source.slice(0,AI_LIMITS.sourceChars) : "");
    setSourceIdentity(typeof reply?.source === "string" && typeof reply?.self === "string" ? {input:reply.source.slice(0,AI_LIMITS.sourceChars),self:reply.self} : null);
    setPersonId(typeof reply?.personId==="string"?reply.personId:null);setThreadId(typeof reply?.threadId==="string"?reply.threadId:null);setPurpose(REPLY_PURPOSES.includes(reply?.purpose)?reply.purpose:"");setMustInclude(typeof reply?.mustInclude==="string"?reply.mustInclude.slice(0,300):"");setReviewed(null);
    setRelationship(typeof reply?.relationship === "string" ? reply.relationship.slice(0,40) : "");
    setStyleSource(typeof style?.source === "string" ? style.source.slice(0,AI_LIMITS.sourceChars) : "");
    setStyleIdentity(typeof style?.source === "string" && typeof style?.self === "string" ? {input:style.source.slice(0,AI_LIMITS.sourceChars),self:style.self} : null);
    setStyleTarget(typeof style?.target === "string" ? style.target.slice(0,40) : "");
    setStyleRelationship(typeof style?.relationship === "string" ? style.relationship.slice(0,40) : "");
    styleStarted.current = Boolean(style?.source);
    setRewriteOriginal(typeof rewrite?.original === "string" ? rewrite.original.slice(0,AI_LIMITS.draftChars) : "");
    setRewriteFeeling(typeof rewrite?.feeling === "string" ? rewrite.feeling.slice(0,AI_LIMITS.feelingChars) : "");
    setRewriteTone(tones.includes(rewrite?.tone) ? rewrite.tone : "");
    setDraftOwner(owner);
    const location = new URL(window.location.href);
    const resumeTab = location.searchParams.get("tab");
    if (resumeTab === "judge" || resumeTab === "style" || resumeTab === "rewrite") {
      setFeature(resumeTab); setWorkspaceActive(true);
      location.searchParams.delete("tab");
      window.history.replaceState(window.history.state, "", `${location.pathname}${location.search}${location.hash}`);
    }
    if (!value.user && location.searchParams.has("auth_error")) {
      setModal("login");setError("로그인을 완료하지 못했어요. 다시 시도해주세요.");
      location.searchParams.delete("auth_error");
      window.history.replaceState(window.history.state, "", `${location.pathname}${location.search}${location.hash}`);
    }
  });
  useEffect(() => {
    const sync = createProfileSync({
      load: () => api<Profile>("me"),
      apply: value => applyProfile(value),
      onError: err => setProfileError(err instanceof Error ? err.message : "계정을 불러오지 못했어요."),
      isBusy: () => actionLock.current,
      window, document,
    });
    profileSync.current = sync;
    return () => { sync.dispose(); profileSync.current = null; };
  }, []);

  useEffect(() => {
    if (draftOwner !== null && draftOwner === (profile?.user?.email || "guest") && !example && !conversation) {
      try { sessionStorage.setItem("reply.draft", JSON.stringify({ owner:draftOwner, source, relationship,personId,threadId,purpose,mustInclude,self:prepared.input===source?prepared.self:undefined })); } catch { /* optional storage */ }
    }
  }, [source,relationship,personId,threadId,purpose,mustInclude,prepared,example,conversation,draftOwner,profile?.user?.email]);
  useEffect(() => {
    if (draftOwner !== null && draftOwner === (profile?.user?.email || "guest") && !styleRecord) {
      try { sessionStorage.setItem("reply.style-draft", JSON.stringify({ owner:draftOwner, source:styleSource,target:styleTarget,relationship:styleRelationship,self:stylePrepared.input===styleSource?stylePrepared.self:undefined })); } catch { /* optional storage */ }
    }
  }, [styleSource,styleTarget,styleRelationship,stylePrepared,styleRecord,draftOwner,profile?.user?.email]);
  useEffect(() => {
    if (draftOwner !== null && draftOwner === (profile?.user?.email || "guest") && !revision) {
      try { sessionStorage.setItem("reply.rewrite-draft",JSON.stringify({owner:draftOwner,original:rewriteOriginal,feeling:rewriteFeeling,tone:rewriteTone})); } catch { /* optional storage */ }
    }
  }, [rewriteOriginal,rewriteFeeling,rewriteTone,revision,draftOwner,profile?.user?.email]);
  const receivePrepared = useCallback((result: PreparedConversation) => setPrepared(result), []);
  const receiveStylePrepared = useCallback((result: PreparedConversation) => setStylePrepared(result), []);
  const receiveJudgePrepared = useCallback((result: PreparedConversation) => setJudgePrepared(result), []);
  useEffect(()=>{
    if(draftOwner!==null&&draftOwner===(profile?.user?.email||"guest")&&!judgment){
      try{sessionStorage.setItem("reply.judge-draft",JSON.stringify({owner:draftOwner,source:judgeSource,relationship:judgeRelationship,self:judgePrepared.input===judgeSource?judgePrepared.self:undefined}));}catch{/* optional storage */}
    }
  },[draftOwner,profile?.user?.email,judgment,judgeSource,judgeRelationship,judgePrepared]);
  useEffect(() => {
    if (!modal && !historyOpen) return;
    const before = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    function focusable() {
      return dialog ? [...dialog.querySelectorAll<HTMLElement>('button,a[href],input,textarea,select,summary,[tabindex]')].filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[hidden],[inert]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden") : [];
    }
    (focusable()[0] || dialog)?.focus();
    function onKey(e: KeyboardEvent) {
      // A portaled select owns focus and Escape until its popup closes.
      if (e.defaultPrevented || document.querySelector('[data-app-select-popup]')) return;
      if (e.key === "Escape" && !actionLock.current) { e.preventDefault(); if (modal) setModal(null); else setHistoryOpen(false); return; }
      if (e.key !== "Tab" || !dialog) return;
      const nodes = focusable();
      if (!nodes.length) { e.preventDefault(); dialog.focus(); return; }
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || !nodes.includes(document.activeElement as HTMLElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !nodes.includes(document.activeElement as HTMLElement))) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = oldOverflow; before?.focus(); };
  }, [modal, historyOpen]);

  function applyRecord(record: Conversation) {
    setVoiceSavedText("");
    setProfile(current=>current?{...current,recentConversation:{id:record.id,title:record.title,personName:current.recentConversation?.id===record.id?current.recentConversation.personName:null,updatedAt:record.updatedAt}}:current);
    setFeature("reply"); setWorkspaceActive(true);
    setPersonId(record.personId||null);setThreadId(record.threadId||null);setPurpose(record.purpose||"");setMustInclude(record.mustInclude||"");setReviewed(record.review||null);
    setConversation(record); setSource(record.rawSource || record.source); setRelationship(record.relationship); setExample(false);
    setSelected(record.selectedIndex); setFeeling(record.feeling); setTone(record.tone); setFinalText(record.finalText); setSaved(true); setCopied(false); setError("");
  }
  function onFailure(err: unknown) {
    if (err instanceof ApiError) {
      if (err.status === 401) { setModal("login"); void refreshProfile(); }
      if (err.code === "QUOTA_EXCEEDED") setModal("billing");
    }
    setError(err instanceof Error ? err.message : "잠시 후 다시 시도해주세요.");
    void refreshProfile();
  }
  async function requestId(signature: string) {
    return pending.id(profile?.user?.email || "guest", signature);
  }
  function clearFailedRequest(err: unknown) {
    if (!(err instanceof ApiError) || (err.status !== 0 && err.code !== "REQUEST_IN_PROGRESS" && err.code !== "INVALID_RESPONSE" && err.code !== "SERVER_ERROR" && err.code !== "STORAGE_UNAVAILABLE")) pending.clear();
  }
  function openHome(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (actionLock.current) return;
    setFeature("reply"); setWorkspaceActive(false); setError("");
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById("hero-title")?.focus({ preventScroll: true });
    });
  }
  function openInput() {
    setFeature("reply"); setWorkspaceActive(true);
    requestAnimationFrame(() => {
      workspace.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!conversation && !example) sourceField.current?.focus({ preventScroll: true });
    });
  }
  function updateStyleSource(text: string) {
    setStyleSource(text); setError("");
    const names = styleSpeakers(text);
    if (!names.includes(styleTarget)) setStyleTarget(names.length === 1 ? names[0] : "");
  }
  function switchFeature(next: Feature) {
    if (actionLock.current) return;
    setFeature(next); setError(""); setWorkspaceActive(true);
    if (next === "style" && !styleStarted.current) {
      updateStyleSource(conversation?.rawSource || currentSource); setStyleRelationship(relationship); styleStarted.current = true;
    }
    if(next==="judge"&&!judgeStarted.current){
      const input=feature==="style"?(styleRecord?.rawSource||styleSource):(conversation?.rawSource||currentSource);
      setJudgeSource(input);setJudgeRelationship(feature==="style"?styleRelationship:relationship);
      const identity=feature==="style"?styleIdentity:sourceIdentity;
      setJudgeIdentity(identity?.input===input?identity:null);judgeStarted.current=true;
    }
  }
  function applyJudgment(record:JudgeRecord){
    setJudgment(record);setJudgeSource(record.rawSource||record.source);setJudgeRelationship(record.relationship);setFeature("judge");setWorkspaceActive(true);setError("");judgeStarted.current=true;
  }
  async function generateJudgment(){
    if(actionLock.current||judgePrepared.input!==judgeSource||judgePrepared.needsSelf||!judgeMessages(judgePrepared.text))return;
    if(!profile?.user){setModal("login");return;}
    actionLock.current=true;setBusy("judge");setError("");
    const payload={source:judgePrepared.text.trim(),rawSource:judgeSource,relationship:judgeRelationship};
    try{
      const result=await api<{judgment:JudgeRecord;usage:Usage}>("judgments","POST",{...payload,requestId:await requestId(JSON.stringify({kind:"judge",...payload}))});
      applyJudgment(result.judgment);setProfile(current=>current?{...current,usage:result.usage}:current);pending.clear();
      try{sessionStorage.removeItem("reply.judge-draft");}catch{/* optional storage */}
    }catch(err){clearFailedRequest(err);onFailure(err);}finally{actionLock.current=false;setBusy(null);}
  }
  function applyStyle(record: StyleRecord) {
    setStyleRecord(record); setStyleSource(record.rawSource || record.source); setStyleTarget(record.target); setStyleRelationship(record.relationship); setFeature("style"); setWorkspaceActive(true); setError(""); styleStarted.current = true;
  }
  async function generateStyle() {
    if (actionLock.current || stylePrepared.needsSelf || styleTargetMessages(stylePrepared.text, styleTarget).join("").trim().length < 10) return;
    if (!profile?.user) { setModal("login"); return; }
    actionLock.current = true; setBusy("style"); setError("");
    const payload = { source: stylePrepared.text.trim(), rawSource:styleSource, target: styleTarget, relationship: styleRelationship };
    try {
      const result = await api<{ analysis: StyleRecord; usage: Usage }>("styles", "POST", { ...payload, requestId: await requestId(JSON.stringify({ kind: "style", ...payload })) });
      applyStyle(result.analysis); setProfile(current => current ? { ...current, usage: result.usage } : current); pending.clear();
      try { sessionStorage.removeItem("reply.style-draft"); } catch { /* optional storage */ }
    } catch (err) { clearFailedRequest(err); onFailure(err); }
    finally { actionLock.current = false; setBusy(null); }
  }
  async function startReplyFromStyle() {
    if (actionLock.current || !styleRecord || !(await saveCurrent())) return;
    setPersonId(null);setThreadId(null);setPurpose("");setMustInclude("");setReviewed(null);
    setConversation(null); setExample(false); setSource(styleRecord.rawSource || styleRecord.source); setRelationship(styleRecord.relationship); setSelected(null); setFeeling(""); setTone(""); setFinalText(""); setSaved(true); setError(""); pending.clear(); openInput();
  }
  async function saveCurrent() {
    if (!conversation || saved || example) return true;
    try {
      await api(`conversations/${conversation.id}`, "PATCH", { selectedIndex: selected, feeling, tone, finalText });
      setSaved(true); return true;
    } catch (err) { onFailure(err); return false; }
  }
  async function startNew(continueCurrent=false) {
    if (actionLock.current || !(await saveCurrent())) return;
    setVoiceSavedText("");
    setThreadId(continueCurrent&&conversation?.personId?(conversation.threadId||conversation.id):null);setPurpose("");setMustInclude("");setReviewed(null);
    setConversation(null); setExample(false); setSource(""); setSelected(null); setFeeling(""); setTone(""); setFinalText(""); setError(""); setSaved(true); pending.clear();
    try { sessionStorage.removeItem("reply.draft"); } catch { /* optional storage */ }
    requestAnimationFrame(() => { workspace.current?.scrollIntoView({ behavior: "smooth" }); sourceField.current?.focus({preventScroll:true}); });
  }
  async function showExample() {
    if (actionLock.current || !(await saveCurrent())) return;
    setPersonId(null);setThreadId(null);setPurpose("");setMustInclude("");setReviewed(null);
    setFeature("reply"); setWorkspaceActive(true); setConversation(null); setExample(true); setSelected(null); setFeeling(""); setTone(""); setFinalText(""); setError(""); setSaved(true);
    workspace.current?.scrollIntoView({ behavior: "smooth" });
  }
  async function generate() {
    if (actionLock.current || prepared.needsSelf || prepared.text.trim().length < 5) return;
    if (!profile?.user) { setModal("login"); return; }
    actionLock.current = true; setBusy("recommend"); setError("");
    const payload = { source: prepared.text.trim(), rawSource:source, relationship,personId,threadId,purpose,mustInclude };
    try {
      const result = await api<{conversation: Conversation; usage: Usage}>("conversations", "POST", { ...payload, requestId: await requestId(JSON.stringify(payload)) });
      applyRecord(result.conversation); setProfile(p => p ? { ...p, usage: result.usage } : p); pending.clear();
      try { sessionStorage.removeItem("reply.draft"); } catch { /* optional storage */ }
    } catch (err) { clearFailedRequest(err); onFailure(err); }
    finally { actionLock.current = false; setBusy(null); }
  }
  async function choosePerson(person:Person|null,topic:string|null) {
    if(actionLock.current||!(await saveCurrent()))return false;
    actionLock.current=true;setBusy("person");
    try {
      if(conversation&&conversation.personId!==(person?.id||null)) {
        const result=await api<{conversation:Conversation}>(`conversations/${conversation.id}/person`,"PATCH",{personId:person?.id||null});
        applyRecord(result.conversation);
      }
      setPersonId(person?.id||null);setThreadId(topic);if(person)setRelationship(person.relationship);setError("");pending.clear();return true;
    }catch(e){onFailure(e);return false;}finally{actionLock.current=false;setBusy(null);}
  }
  function importScreenshot(text:string,append:boolean,capturedSelf:"나"|"__none") {
    const merging = append && Boolean(source.trim());
    const next = merging ? `${source}\n${text}` : text;
    if(next.length>AI_LIMITS.sourceChars){setError("합친 대화가 6,000자를 넘어요. 기존 내용을 줄이거나 추가 옵션을 해제해주세요.");return;}
    const previousSelf = prepared.input===source && !prepared.needsSelf ? prepared.self : undefined;
    // Carry explicit choices through the import. If two different self names
    // would be merged, ask again rather than guessing that they are one person.
    const self = !merging ? capturedSelf : previousSelf==="__none" ? capturedSelf
      : capturedSelf==="__none" ? previousSelf : previousSelf===capturedSelf ? capturedSelf : undefined;
    setSource(next);setSourceIdentity(self?{input:next,self}:null);setError("");setModal(null);pending.clear();
    requestAnimationFrame(()=>sourceField.current?.focus());
  }
  async function readImage(image:string):Promise<ScreenshotReading|null> {
    if(actionLock.current)return null;
    if(!profile?.user){setModal("login");return null;}
    actionLock.current=true;setBusy("screenshot");setError("");
    try {
      const result=await api<{reading:ScreenshotReading;usage:Usage}>("screenshots","POST",{image,requestId:await requestId(JSON.stringify({kind:"screenshot",image}))});
      setProfile(p=>p?{...p,usage:result.usage}:p);pending.clear();return result.reading;
    }catch(e){clearFailedRequest(e);onFailure(e);return null;}finally{actionLock.current=false;setBusy(null);}
  }
  async function reviewExpression() {
    if(!conversation||actionLock.current||!finalText.trim())return;
    actionLock.current=true;setBusy("check");setError("");
    try {
      const result=await api<{checks:ExpressionCheck[];usage:Usage}>(`conversations/${conversation.id}/check`,"POST",{text:finalText,requestId:await requestId(JSON.stringify({kind:"check",id:conversation.id,text:finalText}))});
      setReviewed({text:finalText,checks:result.checks});setConversation(current=>current?{...current,review:{text:finalText,checks:result.checks}}:current);setProfile(p=>p?{...p,usage:result.usage}:p);pending.clear();
    }catch(e){clearFailedRequest(e);onFailure(e);}finally{actionLock.current=false;setBusy(null);}
  }
  async function resumeRecent() {
    const recent=profile?.recentConversation;
    if(!recent||actionLock.current||hasReplyDraft)return;
    actionLock.current=true;setBusy("history");setError("");
    try {const result=await api<{conversation:Conversation}>(`conversations/${recent.id}`);applyRecord(result.conversation);}
    catch(e){if(e instanceof ApiError&&e.status===404)setProfile(p=>p?{...p,recentConversation:null}:p);onFailure(e);}
    finally{actionLock.current=false;setBusy(null);}
  }
  async function writeVoice(path:string,method:string,body:unknown):Promise<VoiceExample[]> {
    if(actionLock.current)throw new Error("처리 중인 작업이 끝난 뒤 다시 시도해주세요.");
    actionLock.current=true;setBusy("voice");
    try {return (await api<{examples:VoiceExample[]}>(path,method,body)).examples;}
    catch(e){if(e instanceof ApiError&&e.status===401){setModal("login");void refreshProfile();}throw e;}
    finally{actionLock.current=false;setBusy(null);}
  }
  async function selectReply(index: number) {
    if (actionLock.current) return;
    setReviewed(conversation?.review||null);setSelected(index); setFinalText(replies[index].text); setSaved(example); setCopied(false); setError("");
    if (conversation) {
      actionLock.current = true; setBusy("save");
      try { await api(`conversations/${conversation.id}`, "PATCH", { selectedIndex: index, feeling, tone, finalText: replies[index].text }); setSaved(true); }
      catch (err) { onFailure(err); }
      finally { actionLock.current = false; setBusy(null); }
    }
  }
  async function refineReply() {
    if (actionLock.current || selected === null) return;
    if (example) { setError("예시는 AI 수정이 적용되지 않아요. 새 대화에서 사용해주세요."); return; }
    if (!conversation) return;
    actionLock.current = true; setBusy("refine"); setError("");
    const payload = { selectedIndex: selected, draftText: finalText, feeling, tone };
    try {
      const result = await api<{conversation: Conversation; usage: Usage}>(`conversations/${conversation.id}/refine`, "POST", { ...payload, requestId: await requestId(JSON.stringify({ ...payload, id: conversation.id })) });
      applyRecord(result.conversation); setProfile(p => p ? { ...p, usage: result.usage } : p); pending.clear();
    } catch (err) { clearFailedRequest(err); onFailure(err); }
    finally { actionLock.current = false; setBusy(null); }
  }
  function applyRevision(record: RewriteRecord) {
    try {sessionStorage.removeItem("reply.rewrite-draft");} catch { /* optional storage */ }
    setRevision(record); setRewriteOriginal(record.original); setRewriteFeeling(record.feeling); setRewriteTone(record.tone); setFeature("rewrite"); setWorkspaceActive(true); setError("");
  }
  async function generateRewrite() {
    if (actionLock.current || rewriteOriginal.trim().length < 2) return;
    if (!profile?.user) { setModal("login"); return; }
    actionLock.current = true; setBusy("rewrite"); setError("");
    const payload = { original: rewriteOriginal.trim(), feeling: rewriteFeeling, tone: rewriteTone };
    try {
      const result = await api<{revision: RewriteRecord; usage: Usage}>("rewrites", "POST", {...payload,requestId:await requestId(JSON.stringify({kind:"rewrite",...payload}))});
      applyRevision(result.revision); setProfile(current => current ? {...current,usage:result.usage} : current); pending.clear();
    } catch(err) { clearFailedRequest(err); onFailure(err); }
    finally { actionLock.current=false;setBusy(null); }
  }
  async function saveRevision(text: string) {
    if (!revision || actionLock.current) return false;
    actionLock.current=true;setBusy("save");
    try {const result=await api<{revision:RewriteRecord}>(`rewrites/${revision.id}`,"PATCH",{text});setRevision(result.revision);setRevisionEdits(current=>{const next={...current};delete next[revision.id];return next;});return true;}
    catch(err){onFailure(err);return false;}
    finally{actionLock.current=false;setBusy(null);}
  }
  async function copy() {
    try { await navigator.clipboard.writeText(finalText); setCopied(true); }
    catch { setError("복사하지 못했어요. 문장을 선택해 복사해주세요."); }
  }
  async function loadHistory(append = false, mode = historyMode) {
    if (!profile?.user) { setModal("login"); return; }
    const loadId = ++historyLoadId.current;
    setHistoryLoading(true); setHistoryError("");
    try {
      const result = await api<{items: HistoryItem[]; next: number | null}>(`${historyPath(mode)}${append && historyNext ? `?before=${historyNext}` : ""}`);
      if (loadId !== historyLoadId.current) return;
      setHistoryItems(items => append ? [...items, ...result.items] : result.items); setHistoryNext(result.next);
    } catch (err) { if (loadId === historyLoadId.current) setHistoryError(err instanceof Error ? err.message : "기록을 불러오지 못했어요."); }
    finally { if (loadId === historyLoadId.current) setHistoryLoading(false); }
  }
  async function openHistory() {
    if (actionLock.current || !profile) return;
    if (!profile?.user) { setModal("login"); return; }
    if (!(await saveCurrent())) return;
    setHistoryOpen(true); setHistoryQuery(""); setHistoryMode(feature); setHistoryItems([]); setHistoryNext(null); void loadHistory(false, feature);
  }
  async function openRecord(id: string) {
    if (actionLock.current) return;
    actionLock.current = true; setBusy("history");
    try {
      if (historyMode === "judge") { const data = await api<{judgment:JudgeRecord}>(`judgments/${id}`); applyJudgment(data.judgment); }
      else if (historyMode === "style") { const data = await api<{analysis: StyleRecord}>(`styles/${id}`); applyStyle(data.analysis); }
      else if (historyMode === "rewrite") { const data = await api<{revision: RewriteRecord}>(`rewrites/${id}`); applyRevision(data.revision); }
      else { const data = await api<{conversation: Conversation}>(`conversations/${id}`); applyRecord(data.conversation); }
      setHistoryOpen(false); requestAnimationFrame(() => {
        const element = document.getElementById(historyMode === "judge" ? "judge-report-heading" : historyMode === "style" ? "style-report-heading" : historyMode === "rewrite" ? "rewrite-tabpanel" : "reply-tabpanel");
        if (historyMode === "style" || historyMode === "judge") element?.focus({preventScroll:true});
        element?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    catch (err) { setHistoryError(err instanceof Error ? err.message : "기록을 불러오지 못했어요."); }
    finally { actionLock.current = false; setBusy(null); }
  }
  async function deleteRecord() {
    if (!deleteId || actionLock.current) return;
    actionLock.current = true; setBusy("history");
    try { await api(`${historyPath(historyMode)}/${deleteId}`, "DELETE", {}); setHistoryItems(items => items.filter(item => item.id !== deleteId)); if(historyMode === "judge" && judgment?.id === deleteId){setJudgment(null);setJudgeSource("");} if (historyMode === "style" && styleRecord?.id === deleteId) { setStyleRecord(null); setStyleSource(""); setStyleTarget(""); } if (historyMode === "reply" && conversation?.id === deleteId) { setConversation(null); setSource(""); setSelected(null); setSaved(true); } if (historyMode === "rewrite" && revision?.id === deleteId) { setRevision(null); setRewriteOriginal(""); setRewriteFeeling(""); setRewriteTone(""); } setModal(null); setDeleteId(null); void refreshProfile(); }
    catch (err) { onFailure(err); }
    finally { actionLock.current = false; setBusy(null); }
  }
  async function checkout(packId: string, requestId: string): Promise<TemporaryTicket | null> {
    if (!profile?.user) { setModal("login"); return null; }
    if (!profile.paymentsReady || actionLock.current) return null;
    actionLock.current = true; setBusy("billing"); setError("");
    try {
      const result = await api<{ ticket: TemporaryTicket; usage: Usage }>("billing/temporary", "POST", { packId, requestId });
      setProfile(current => current ? { ...current, usage: result.usage } : current);
      return result.ticket;
    } catch (err) { onFailure(err); return null; }
    finally { actionLock.current = false; setBusy(null); }
  }
  return (
    <div className={`app${workspaceActive ? " is-working" : ""}`}>
      <header className="header" inert={Boolean(modal || historyOpen)}>
        <Link className="wordmark" href="/" aria-label="답장 홈" aria-disabled={isWorking || undefined} onClick={openHome}>답장<span>.</span></Link>
        <nav aria-label="메인 메뉴">
          <button className="nav-button" onClick={openHistory} disabled={isWorking || !profile}><History size={16}/><span>기록</span></button>
          <button className="nav-button" onClick={() => { setError(""); setModal("billing"); }} disabled={isWorking}><span>이용권</span></button>
          <button className="account-button" onClick={() => setModal(profile?.user ? "account" : "login")} disabled={isWorking || (!profile && !profileError)}><UserRound size={16}/><span>{profile?.user ? "내 계정" : "로그인"}</span></button>
        </nav>
      </header>
      <main inert={Boolean(modal || historyOpen)}>
        <section className="hero" aria-labelledby="hero-title" hidden={workspaceActive}>
          <ConversationDoodles/>
          <h1 id="hero-title" tabIndex={-1}>이럴 땐, <span>뭐라고</span> 답할까?</h1>
          <p>대화에 맞는 답장 세 가지.</p>
          <button className="primary hero-action" onClick={openInput} disabled={entryDisabled}>답장 쓰기</button>
          <button className="text-button hero-example" onClick={showExample} disabled={entryDisabled}>예시 보기</button>
        </section>
        <AppTabs id="feature" label="기능 선택" value={feature} onChange={switchFeature} disabled={isWorking} className={`feature-tabs${(feature === "reply" ? conversation || example : feature === "style" ? styleRecord : feature === "judge" ? judgment : revision) ? " has-result" : ""}`} options={[{value:"reply",label:"답장 쓰기",panel:"reply-tabpanel"},{value:"rewrite",label:"문장 다듬기",panel:"rewrite-tabpanel"},{value:"style",label:"상대 스타일",panel:"style-tabpanel"},{value:"judge",label:"AI 판사",panel:"judge-tabpanel"}]}/>
        <div id="reply-tabpanel" role="tabpanel" aria-labelledby="feature-reply" hidden={feature !== "reply"}>
        {!conversation&&!example&&!hasReplyDraft&&profile?.user&&profile.recentConversation&&<div className="recent-return-container"><button className="recent-return" disabled={isWorking} onClick={()=>void resumeRecent()}><span><History size={15}/>최근 작업으로 돌아가기</span><span>{profile.recentConversation.personName?`${profile.recentConversation.personName} · `:""}{profile.recentConversation.title}</span></button></div>}
        <section className={`workspace${!conversation && !example ? " is-entry" : ""}`} ref={workspace} aria-label="답장 작성">
          {(conversation || example) && <div className="workspace-top"><span>{example ? "예시" : conversation ? conversation.title : "새 대화"}</span><div>{conversation && <span className="save-state">{saved ? <><Check size={13}/> 저장됨</> : "저장 전"}</span>}{(conversation || example) && <button className="text-button" onClick={()=>void startNew()} disabled={isWorking}><Plus size={15}/>새 이야기</button>}{conversation?.personId&&<button className="text-button" onClick={()=>void startNew(true)} disabled={isWorking}>이어서 답장</button>}</div></div>}
          <PeopleBar key={profile?.user?.email||"guest"} owner={profile?.user?.email||null} personId={personId} threadId={threadId} recordId={conversation?.id} disabled={entryDisabled||example} onChoose={choosePerson} onLogin={()=>setModal("login")} onError={setError}/>
          <div className="columns">
            <section className={`source-panel${conversation || example ? " has-source" : ""}${sourceOpen ? " source-open" : ""}`} aria-labelledby="source-heading">
              <div className="panel-heading"><h2 id="source-heading">대화</h2>{conversation || example ? <button className="text-button" onClick={async () => { if (!(await saveCurrent())) return; setConversation(null); setExample(false); setSource(conversation?.rawSource || currentSource); setSelected(null); setSaved(true); pending.clear(); }} disabled={isWorking}>수정</button> : <button className="copy-guide-trigger" aria-haspopup="dialog" aria-controls={modal === "copy-guide" ? "copy-guide-dialog" : undefined} onClick={() => setModal("copy-guide")} disabled={isWorking}><CircleHelp size={16}/><span>내보내기 안내</span></button>}</div>
              {(conversation || example) && <button className="text-button mobile-source-toggle" aria-expanded={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>{sourceOpen ? "원문 접기" : "원문 보기"}</button>}
              {conversation || example ? <div className="record-source-body"><ConversationReading source={currentSource}/>{conversation?.rawSource && conversation.rawSource !== currentSource && <details className="original-source"><summary>붙여넣은 원문</summary><pre>{conversation.rawSource}</pre></details>}</div> : <>
                <div className="entry-tools"><button className="text-button import-trigger" onClick={()=>setModal("import")} disabled={entryDisabled}><FileUp size={16}/><span>파일 불러오기</span></button></div>
                <ConversationInput id="source" inputRef={sourceField} initialSelf={sourceIdentity?.input===source?sourceIdentity.self:undefined} value={source} onChange={text => {setSource(text);setError("");}} onPrepared={receivePrepared} disabled={entryDisabled} placeholder={"상대: 오늘 약속, 다음 주로 미루면 안 될까?\n나: 나 오늘 일정 비워뒀는데.\n상대: 요즘 너무 정신이 없어서 그래."}/>
                <div className="input-tools"><div><button className="text-button" onClick={()=>{if(!profile?.user)setModal("login");else setModal("screenshot");}} disabled={entryDisabled}><ImagePlus size={16}/>캡처</button></div><div className="purpose-field"><label className="sr-only" htmlFor="reply-purpose">답장 목적</label><AppSelect id="reply-purpose" value={purpose} onChange={setPurpose} disabled={entryDisabled} options={REPLY_PURPOSES.map(value=>({value,label:value||"목적 선택"}))}/></div></div>
                <details className="reply-options"><summary>꼭 전할 내용{!personId?" · 관계":""}</summary><label className="field-label" htmlFor="must-include">꼭 전할 내용 <span>선택</span></label><input id="must-include" value={mustInclude} onChange={e=>setMustInclude(e.target.value)} maxLength={300} disabled={entryDisabled} placeholder="금요일 저녁은 가능해"/>
                {!personId&&<div className="entry-relationship"><label className="field-label" htmlFor="relationship">상대와의 관계</label><AppSelect id="relationship" value={relationship} onChange={setRelationship} disabled={entryDisabled} options={[{value:"",label:"선택 안 함"},...["친구","연인","가족","직장 동료","상사","거래처","기타"].map(value=>({value,label:value}))]}/></div>}</details>
                <div className="entry-bottom">
                  <div className="entry-submit"><p className="usage-note">{quota ? `오늘 무료 ${quota.freeRemaining}/${quota.dailyLimit}회${quota.credits ? ` · 이용권 ${quota.credits}회` : ""}${quota.temporaryCredits ? ` · 임시 ${quota.temporaryCredits.toLocaleString()}회` : ""}` : `하루 ${FREE_DAILY}회 무료`}</p><button className="primary generate-button" onClick={generate} disabled={prepared.needsSelf || prepared.text.trim().length < 5 || isWorking || !profile}>{busy === "recommend" ? <><Loader2 className="spin" size={17}/>답장 작성 중</> : "답장 추천"}</button></div>
                </div>
                {profile && !profile.aiReady && <p className="availability">AI 연결 준비 중</p>}
              </>}
            </section>
            {replies.length > 0 && <section className="result-panel" aria-labelledby="result-heading">
              <div className="panel-heading"><h2 id="result-heading" tabIndex={-1}>추천 답장</h2>{replies.length > 0 && <span className="secondary">3</span>}</div>
              <div className="reply-list">{replies.map((reply, index) => <article className="reply-item" key={index}>
                <button className={`reply-choice ${selected === index ? "selected" : ""}`} onClick={() => void selectReply(index)} aria-expanded={selected === index} aria-controls={selected === index ? "composer" : undefined} disabled={isWorking}>
                  <span className="reply-heading"><span>{reply.label}</span><span className="reply-action">{selected === index ? <><Check size={14}/>선택됨</> : "선택"}</span></span><span className="reply-text">{reply.text}</span>
                </button>
                {selected === index && <section className="composer" id="composer" aria-label="답장 수정">
                  <label className="field-label" htmlFor="feeling">감정·답장 방향 <span>선택</span></label>
                  <textarea id="feeling" value={feeling} onChange={e => { setFeeling(e.target.value); setSaved(false); }} disabled={isWorking} maxLength={AI_LIMITS.feelingChars} placeholder="서운하지만, 싸우고 싶진 않아."/>
                  <div className="tone-row" aria-label="말투">{tones.map(item => <button key={item} className="tone" aria-pressed={tone === item} disabled={isWorking} onClick={() => { setTone(tone === item ? "" : item); setSaved(false); }}>{item}</button>)}</div>
                  <div className="refine-row"><button className="primary" onClick={refineReply} disabled={isWorking || example}>{busy === "refine" ? <><Loader2 className="spin" size={16}/>수정 중</> : "AI로 다듬기"}</button><span className="secondary">1회 사용</span></div>
                  {conversation && (feeling !== conversation.feeling || tone !== conversation.tone) && <p className="input-hint" role="status">바꾼 감정·말투는 ‘AI로 다듬기’를 눌러야 반영돼요.</p>}
                  <label className="field-label final-label" htmlFor="final">답장</label>
                  <textarea id="final" className="final-text" value={finalText} onChange={e => { setFinalText(e.target.value); setVoiceSavedText(""); setSaved(false); setCopied(false); }} disabled={isWorking} maxLength={AI_LIMITS.draftChars}/>
                  {(()=>{const original=finalText===reply.text;const checks=reviewed?.text===finalText?reviewed.checks:original?reply.checks:undefined;return <div className="expression-area">
                    {checks&&checks.length>0&&<details className="expression-review"><summary>표현 살펴보기 <span>{checks.length}곳</span></summary>{checks.map((item,i)=><div className="expression-item" key={i}><q>{item.quote}</q><p>{item.reason}</p><p className="expression-alternative">{finalText.replace(item.quote,item.alternative)}</p><button className="text-button" disabled={isWorking} onClick={()=>{const text=finalText.replace(item.quote,item.alternative);if(text.length>AI_LIMITS.draftChars){setError("바꾼 답장이 2,000자를 넘어요. 먼저 문장을 줄여주세요.");return;}setFinalText(text);setReviewed(null);setSaved(false);setCopied(false);}}>이렇게 바꾸기</button></div>)}</details>}
                    {reviewed?.text===finalText&&checks?.length===0&&<p className="input-hint" role="status">이 문장에서 짚을 표현은 찾지 못했어요.</p>}
                    {!original&&reviewed?.text!==finalText&&conversation&&<button className="text-button" disabled={isWorking||!finalText.trim()} onClick={()=>void reviewExpression()}>{busy==="check"?"표현 확인 중":"표현 확인 · 1회"}</button>}
                  </div>;})()}
                  <div className="final-actions">{conversation&&<button className="text-button voice-save-trigger" disabled={isWorking||!finalText.trim()} onClick={()=>{setVoiceDraft(finalText);setError("");setModal("voice");}}>{voiceSavedText===finalText.trim()?"말투 저장됨":"말투로 저장"}</button>}{conversation && <button className="secondary-button" disabled={saved || isWorking} onClick={async () => { setBusy("save"); await saveCurrent(); setBusy(null); }}>{saved ? "저장됨" : "저장"}</button>}<button className="secondary-button" onClick={copy} disabled={!finalText}>{copied ? <Check size={15}/> : <Copy size={15}/>}{copied ? "복사됨" : "복사"}</button></div>{voiceSavedText&&<p className="voice-feedback" role="status">말투 예시로 저장했어요.</p>}
                </section>}
              </article>)}</div>
            </section>}
          </div>
        </section>
        </div>
        <div id="rewrite-tabpanel" role="tabpanel" aria-labelledby="feature-rewrite" hidden={feature !== "rewrite"}>
          <RewriteWorkspace key={revision?.id||"draft"} original={rewriteOriginal} feeling={rewriteFeeling} tone={rewriteTone} record={revision} edited={revision ? revisionEdits[revision.id] ?? revision.text : ""} onEdited={text=>{if(revision)setRevisionEdits(current=>({...current,[revision.id]:text}));}} busy={isWorking} ready={Boolean(profile)} quota={quota ?? null} onOriginal={setRewriteOriginal} onFeeling={setRewriteFeeling} onTone={setRewriteTone} onGenerate={() => void generateRewrite()} onSave={saveRevision} onNew={() => {setRevision(null);setRewriteOriginal("");setRewriteFeeling("");setRewriteTone("");setError("");pending.clear();requestAnimationFrame(()=>document.getElementById("rewrite-original")?.focus());}}/>
        </div>
        <div id="style-tabpanel" role="tabpanel" aria-labelledby="feature-style" hidden={feature !== "style"}>
          <StyleWorkspace source={styleSource} target={styleTarget} relationship={styleRelationship} record={styleRecord} busy={isWorking} analyzing={busy === "style"} ready={Boolean(profile)} quota={quota ?? null} onSource={updateStyleSource} initialSelf={styleIdentity?.input===styleSource?styleIdentity.self:styleSource === source ? prepared.self : undefined} onPrepared={receiveStylePrepared} onTarget={setStyleTarget} onRelationship={setStyleRelationship} onAnalyze={() => void generateStyle()} onEdit={() => { setStyleRecord(null); pending.clear(); requestAnimationFrame(() => document.getElementById("style-source")?.focus()); }} onNew={() => { setStyleRecord(null); setStyleSource(""); setStyleTarget(""); setStyleRelationship(""); setError(""); pending.clear(); requestAnimationFrame(() => document.getElementById("style-source")?.focus()); }} onImport={() => setModal("import")} onGuide={() => setModal("copy-guide")} onReply={() => void startReplyFromStyle()}/>
        </div>
        <div id="judge-tabpanel" role="tabpanel" aria-labelledby="feature-judge" hidden={feature!=="judge"}>
          <JudgeWorkspace key={judgment?.id||"judge-draft"} source={judgeSource} relationship={judgeRelationship} prepared={judgePrepared} record={judgment} busy={isWorking} analyzing={busy==="judge"} ready={Boolean(profile)} quota={quota??null} initialSelf={judgeIdentity?.input===judgeSource?judgeIdentity.self:undefined} onSource={text=>{setJudgeSource(text);setError("");}} onPrepared={receiveJudgePrepared} onRelationship={setJudgeRelationship} onAnalyze={()=>void generateJudgment()} onImport={()=>setModal("import")} onGuide={()=>setModal("copy-guide")} onEdit={()=>{setJudgment(null);pending.clear();requestAnimationFrame(()=>document.getElementById("judge-source")?.focus());}} onNew={()=>{setJudgment(null);setJudgeSource("");setJudgeRelationship("");setJudgeIdentity(null);setError("");pending.clear();requestAnimationFrame(()=>document.getElementById("judge-source")?.focus());}}/>
        </div>
        {(error || profileError) && !modal && <div className="page-error" role="alert">{error || profileError}{profileError && <button className="text-button" onClick={refreshProfile}>다시 연결</button>}</div>}
      </main>
      {historyOpen && !modal && <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !isWorking) setHistoryOpen(false); }}><aside className="history-drawer" role="dialog" aria-modal="true" aria-labelledby="history-title" tabIndex={-1}>
        <div className="dialog-header"><h2 id="history-title">기록</h2><button className="icon-button" aria-label="기록 닫기" onClick={() => setHistoryOpen(false)}><X size={21}/></button></div>
        <AppTabs id="history" label="기록 종류" value={historyMode} disabled={isWorking} className="history-tabs" options={[{value:"reply",label:"답장",panel:"history-items"},{value:"rewrite",label:"문장 다듬기",panel:"history-items"},{value:"style",label:"상대 스타일",panel:"history-items"},{value:"judge",label:"AI 판사",panel:"history-items"}]} onChange={mode => { setHistoryMode(mode); setHistoryItems([]); setHistoryNext(null); setHistoryQuery(""); void loadHistory(false,mode); }}/>
        <label className="sr-only" htmlFor="history-search">불러온 기록 검색</label><input id="history-search" className="history-search" placeholder="불러온 기록 검색" value={historyQuery} onChange={e => setHistoryQuery(e.target.value)}/>
        <div className="history-list" id="history-items" role="tabpanel" aria-labelledby={`history-${historyMode}`}>
          {historyMatches.map(item => <div className="history-item" key={item.id}><button className="history-open" onClick={() => openRecord(item.id)} disabled={isWorking}><span className="history-date">{new Date(item.createdAt).toLocaleDateString("ko-KR")}</span><strong>{item.title}</strong><span className="history-preview">{item.preview}</span></button><button className="icon-button delete-button" aria-label={`${item.title} 삭제`} onClick={() => { setDeleteId(item.id); setModal("delete"); }} disabled={isWorking}><Trash2 size={16}/></button></div>)}
          {!historyLoading && historyItems.length > 0 && !historyMatches.length && <p className="empty-history" role="status">불러온 기록에서 찾지 못했어요.</p>}
          {!historyLoading && !historyItems.length && <p className="empty-history">{historyMode === "style" ? "저장한 스타일 분석이 없어요." : historyMode === "rewrite" ? "다듬은 문장이 없어요." : "저장한 대화가 없어요."}</p>}{historyError && <p className="error" role="alert">{historyError}</p>}{historyLoading && <div className="history-loader"><Loader2 className="spin" size={20}/></div>}{historyNext && <button className="secondary-button load-more" onClick={() => loadHistory(true)} disabled={historyLoading}>이전 기록 더 보기</button>}
        </div>
      </aside></div>}
      {modal && <div className={`overlay${(modal === "copy-guide" || modal === "import" || modal === "screenshot" || modal === "voice") ? " copy-guide-overlay" : ""}`} onMouseDown={e => { if (e.target === e.currentTarget && !isWorking) { setModal(null); setError(""); } }}><section className={`dialog${modal === "account" ? " account-dialog" : ""}${(modal === "copy-guide" || modal === "import" || modal === "screenshot" || modal === "voice") ? " copy-guide-dialog" : ""}`} id={modal === "copy-guide" ? "copy-guide-dialog" : undefined} role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1}><button className="icon-button dialog-close" aria-label="닫기" disabled={isWorking} onClick={() => { setModal(null); setError(""); }}><X size={20}/></button>
        {modal === "copy-guide" && <ConversationCopyGuide onImport={() => setModal("import")}/>}
        {modal === "import" && <ConversationImport hasDraft={Boolean((feature === "judge" ? judgeSource : feature === "style" ? styleSource : source).trim())} onGuide={() => setModal("copy-guide")} onImport={(text,self) => { const identity=self?{input:text,self}:null; if(feature === "judge"){setJudgeSource(text);setJudgeIdentity(identity);setJudgment(null);} else if (feature === "style") { updateStyleSource(text); setStyleIdentity(identity); setStyleRecord(null); } else {setSource(text);setSourceIdentity(identity);} setWorkspaceActive(true);setError(""); pending.clear(); setModal(null); requestAnimationFrame(() => { const field = feature === "judge" ? document.getElementById("judge-source") : feature === "style" ? document.getElementById("style-source") : sourceField.current; field?.focus(); field?.scrollIntoView({ block: "center" }); }); }}/>}
        {modal === "screenshot" && <ScreenshotImport busy={isWorking} hasDraft={Boolean(source.trim())} onRead={readImage} onImport={importScreenshot}/>}
        {modal === "voice" && <VoiceExamples key={profile?.user?.email||"guest"} initialText={draftOwner===profile?.user?.email?voiceDraft:""} onList={async()=> (await api<{examples:VoiceExample[]}>("voice")).examples} onSave={(text,id)=>writeVoice("voice","POST",{text,id})} onDelete={async id=>{const examples=await deleteVoiceWithRecovery(id,()=>writeVoice(`voice/${id}`,"DELETE",{}),async()=>(await api<{examples:VoiceExample[]}>("voice")).examples);if(!examples.some(item=>item.text===voiceSavedText))setVoiceSavedText("");return examples;}} onSaved={text=>{setVoiceSavedText(text);if(voiceDraft)setModal(null);}}/>}
        {modal === "login" && <><h2 id="dialog-title">로그인</h2><p className="dialog-copy">하루 {FREE_DAILY}회 무료. 대화와 결과는 계정에 저장돼요.</p><a className="primary login-link" href={profile?.authProvider === "google" ? `/auth/start?return_to=${encodeURIComponent(feature === "reply" ? "/" : `/?tab=${feature}`)}` : loginPath} target="_top">{profile?.authProvider === "google" ? "Google로 계속하기" : "로그인하고 계속"}</a><p className="small-note">입력 중인 대화는 로그인 후 이어져요.</p></>}
        {modal === "account" && <><header className="account-heading"><h2 id="dialog-title">내 계정</h2><p className="account-email">{profile?.user?.email}</p></header><dl className="account-usage"><div><dt>오늘 무료</dt><dd>{quota?.freeRemaining ?? 0} / {quota?.dailyLimit ?? FREE_DAILY}회</dd></div>{Boolean(quota?.credits) && <div><dt>이용권</dt><dd>{quota!.credits.toLocaleString()}회</dd></div>}<div><dt>임시 이용권</dt><dd>{(quota?.temporaryCredits ?? 0).toLocaleString()}회</dd></div></dl><div className="account-actions"><button className="secondary-button" onClick={()=>{setVoiceDraft("");setError("");setModal("voice");}}>내 말투 관리</button><button className="primary" onClick={() => setModal("billing")}>이용권 충전</button></div><RecordExport key={profile?.user?.email || "guest"}/><footer className="account-footer"><a className="signout" onClick={() => {pending.clear();clearPendingRequestStorage(() => sessionStorage);for(const key of ["reply.draft","reply.style-draft","reply.rewrite-draft","reply.judge-draft"])try{sessionStorage.removeItem(key);}catch{/* optional storage */}}} href="/signout-with-chatgpt?return_to=%2F" target="_top">로그아웃</a></footer></>}
        {modal === "billing" && <TicketCheckout owner={profile?.user?.email || null} usage={quota ?? null} signedIn={Boolean(profile?.user)} loadingProfile={!profile} busy={isWorking} onCheckout={checkout} onContinue={() => setModal(null)}/>}
        {modal === "delete" && <><h2 id="dialog-title">기록을 삭제할까?</h2><p className="dialog-copy">{historyMode === "judge" ? "대화와 AI 판단 결과가 함께 삭제돼요." : historyMode === "style" ? "대화와 스타일 분석 결과가 함께 삭제돼요." : historyMode === "rewrite" ? "쓴 문장과 다듬은 결과가 함께 삭제돼요." : "대화와 추천·수정한 답장이 함께 삭제돼요."}</p><div className="dialog-actions"><button className="secondary-button" onClick={() => setModal(null)} disabled={isWorking}>취소</button><button className="danger-button" onClick={deleteRecord} disabled={isWorking}>삭제</button></div></>}
        {error && <p className="error dialog-error" role="alert">{error}</p>}
      </section></div>}
    </div>
  );
}
