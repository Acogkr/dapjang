import { env } from "./runtime";
import { getRequestUser } from "./auth";
import { z } from "zod";
import { recommend, refine, analyzeStyle, judgeConversation, checkExpression, readScreenshot, ServiceError } from "./ai";
import { judgeMessages } from "@reply/shared/judge-input";
import type { JudgeRecord } from "@reply/shared/judge-types";
import { recentReplyContext, REPLY_PURPOSES, type Person, type PersonTopic, type ScreenshotReading } from "@reply/shared/people";
import { styleTargetMessages } from "@reply/shared/style-input";
import type { StyleRecord } from "@reply/shared/style-types";
import type { RewriteRecord } from "@reply/shared/rewrite-types";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { VOICE_LIMITS, type VoiceExample, CREDIT_PACK, FREE_DAILY, TEMPORARY_BILLING, TEMPORARY_CREDIT_PACKS, koreaDay, usageView, verifyPayment, type Conversation, type Reply } from "@reply/shared/domain";
import { REFUND_SQL, RELEASE_SQL, RESERVE_SQL } from "./quota-sql";
import { GRANT_TEMPORARY_CREDITS_SQL, RECORD_TEMPORARY_TICKET_SQL } from "./ticket-sql";
import { createRecordExport, recordExportStatus, downloadRecordExport, deleteRecordExport } from "./record-exports";

type Account = { user_id: string; day_key: string; free_used: number; credits: number; temporary_credits: number; active_job: string | null; active_since: number | null };
type TicketRow = { id: string; user_id: string; pack_id: string; credits: number; preview_amount: number; created_at: number };
type RecordRow = { checked_text: string; checks_json:string; person_id: string | null; thread_id: string | null; purpose: string; must_include: string; id: string; user_id: string; title: string; source: string; raw_source: string; relationship: string; replies_json: string; selected_index: number | null; feeling: string; tone: string; final_text: string; created_at: number; updated_at: number };
type Job = { id: string; user_id: string; input_hash: string; status: string; response_json: string | null };
type Order = { id: string; user_id: string; amount: number; credits: number; status: string; payment_key: string | null };
type StyleRow = { id: string; user_id: string; source: string; raw_source: string; target: string; relationship: string; report_json: string; created_at: number };
type JudgeRow = { id: string; user_id: string; source: string; raw_source: string; relationship: string; report_json: string; created_at: number };
type RewriteRow = { id: string; user_id: string; original: string; feeling: string; tone: string; result_text: string; created_at: number; updated_at: number };
const idSchema = z.string().uuid();
const toneSchema = z.enum(["", "부드럽게", "단호하게", "짧게", "정중하게"]);
const personInput = z.object({ name:z.string().trim().min(1).max(40), relationship:z.string().max(40).default(""), notes:z.string().max(1200).default(""), myTone:z.string().max(300).default("") }).strict();
type PersonRow = {id:string;user_id:string;name:string;relationship:string;notes:string;my_tone:string;created_at:number;updated_at:number};
const personView = (r:PersonRow):Person => ({id:r.id,name:r.name,relationship:r.relationship,notes:r.notes,myTone:r.my_tone,createdAt:r.created_at,updatedAt:r.updated_at});
async function ownedPerson(id:string,userId:string) {
  if(!idSchema.safeParse(id).success) throw new ServiceError(404,"NOT_FOUND","사람을 찾을 수 없어요.");
  const row=await database().prepare("SELECT * FROM people WHERE id=? AND user_id=?").bind(id,userId).first<PersonRow>();
  if(!row) throw new ServiceError(404,"NOT_FOUND","사람을 찾을 수 없어요.");
  return row;
}
const generationInput = z.object({ requestId: idSchema, source: z.string().trim().min(5).max(AI_LIMITS.sourceChars), rawSource: z.string().max(AI_LIMITS.sourceChars).default(""), relationship: z.string().max(40).default(""), personId:idSchema.nullable().default(null), threadId:idSchema.nullable().default(null), purpose:z.enum(REPLY_PURPOSES).default(""), mustInclude:z.string().max(300).default("") });
const refineInput = z.object({ requestId: idSchema, selectedIndex: z.number().int().min(0).max(2), draftText: z.string().trim().max(AI_LIMITS.draftChars).default(""), feeling: z.string().max(AI_LIMITS.feelingChars).default(""), tone: toneSchema.default("") });
const patchInput = z.object({ selectedIndex: z.number().int().min(0).max(2).nullable(), feeling: z.string().max(AI_LIMITS.feelingChars), tone: toneSchema, finalText: z.string().max(AI_LIMITS.draftChars) });
const styleInput = z.object({ requestId: idSchema, source: z.string().trim().min(10).max(AI_LIMITS.sourceChars), rawSource: z.string().max(AI_LIMITS.sourceChars).default(""), target: z.string().trim().min(1).max(40), relationship: z.string().max(40).default("") }).strict();
const judgeInput = z.object({ requestId: idSchema, source: z.string().trim().min(10).max(AI_LIMITS.sourceChars), rawSource: z.string().max(AI_LIMITS.sourceChars).default(""), relationship: z.string().max(40).default("") }).strict();
const rewriteInput = z.object({ requestId: idSchema, original: z.string().trim().min(2).max(AI_LIMITS.draftChars), feeling: z.string().max(AI_LIMITS.feelingChars).default(""), tone: toneSchema.default("") }).strict();
export function database() {
  if (!env.DB) throw new ServiceError(503, "STORAGE_UNAVAILABLE", "기록 저장소에 연결할 수 없어요.");
  return env.DB;
}
function aiKey() { return env.OPENAI_API_KEY ?? ""; }
function model() { return env.OPENAI_MODEL || "gpt-6-luna"; }
function paymentsReady() {
  const client = env.TOSS_CLIENT_KEY ?? "", secret = env.TOSS_SECRET_KEY ?? "";
  return env.PAYMENTS_ENABLED === "true" && ((client.startsWith("test_ck_") && secret.startsWith("test_sk_")) || (client.startsWith("live_ck_") && secret.startsWith("live_sk_")));
}
function mapRecord(row: RecordRow): Conversation {
  return { review:row.checked_text?{text:row.checked_text,checks:JSON.parse(row.checks_json||"[]")}:undefined,personId:row.person_id??null,threadId:row.thread_id??null,purpose:row.purpose||"",mustInclude:row.must_include||"", id: row.id, title: row.title, source: row.source, rawSource:row.raw_source || row.source, relationship: row.relationship, replies: JSON.parse(row.replies_json), selectedIndex: row.selected_index, feeling: row.feeling, tone: row.tone, finalText: row.final_text, createdAt: row.created_at, updatedAt: row.updated_at };
}
function mapStyle(row: StyleRow): StyleRecord {
  return { id: row.id, source: row.source, rawSource:row.raw_source || row.source, target: row.target, relationship: row.relationship, report: JSON.parse(row.report_json), createdAt: row.created_at };
}
function mapJudge(row: JudgeRow): JudgeRecord {
  return { id: row.id, source: row.source, rawSource: row.raw_source || row.source, relationship: row.relationship, report: JSON.parse(row.report_json), createdAt: row.created_at };
}
function mapRewrite(row: RewriteRow): RewriteRecord {
  return { id: row.id, original: row.original, feeling: row.feeling, tone: row.tone, text: row.result_text, createdAt: row.created_at, updatedAt: row.updated_at };
}
async function account(userId: string): Promise<Account> {
  const db = database();
  await db.prepare("INSERT INTO accounts (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING").bind(userId).run();
  let row = await db.prepare("SELECT * FROM accounts WHERE user_id = ?").bind(userId).first<Account>();
  if (!row) throw new ServiceError(503, "STORAGE_UNAVAILABLE", "계정 정보를 불러올 수 없어요.");
  if (row.active_job && (row.active_since ?? 0) < Date.now() - 120000) {
    await db.batch([
      db.prepare("UPDATE jobs SET status = 'failed' WHERE id = ? AND user_id = ? AND status = 'pending'").bind(row.active_job, userId),
      db.prepare(REFUND_SQL).bind(userId, row.active_job),
    ]);
    row = (await db.prepare("SELECT * FROM accounts WHERE user_id = ?").bind(userId).first<Account>())!;
  }
  return row;
}
async function owned(id: string, userId: string) {
  if (!idSchema.safeParse(id).success) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
  const row = await database().prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?").bind(id, userId).first<RecordRow>();
  if (!row) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
  return row;
}
async function hash(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(b => b.toString(16).padStart(2, "0")).join("");
}
function replayJob<T>(prior: Job, userId: string, inputHash: string): T {
  if (prior.user_id !== userId || prior.input_hash !== inputHash) throw new ServiceError(409, "REQUEST_CONFLICT", "요청 정보를 확인해주세요.");
  if (prior.status === "success" && prior.response_json) return JSON.parse(prior.response_json) as T;
  if (prior.status === "deleted") throw new ServiceError(410, "REQUEST_DELETED", "이전 요청은 종료됐어요. 기록을 다시 열거나 새로 작성해주세요.");
  throw new ServiceError(409, prior.status === "pending" ? "REQUEST_IN_PROGRESS" : "REQUEST_FAILED", prior.status === "pending" ? "이전 요청을 처리 중이에요." : "새 요청으로 다시 시도해주세요.");
}
async function reserve<T = { conversation: Conversation }>(userId: string, requestId: string, kind: string, input: unknown, conversationId: string | null) {
  const db = database();
  await account(userId);
  const inputHash = await hash(input);
  const prior = await db.prepare("SELECT * FROM jobs WHERE id = ?").bind(requestId).first<Job>();
  if (prior) return replayJob<T>(prior, userId, inputHash);
  if (!aiKey()) throw new ServiceError(503, "AI_NOT_CONFIGURED", "AI 연결을 준비 중이에요. 사용 횟수는 차감되지 않았어요.");
  let results: D1Result[];
  try {
    results = await db.batch([
      db.prepare("INSERT INTO jobs (id,user_id,conversation_id,kind,input_hash,status,created_at) VALUES (?,?,?,?,?,'pending',?)").bind(requestId, userId, conversationId, kind, inputHash, Date.now()),
      db.prepare(RESERVE_SQL).bind(requestId, Date.now(), koreaDay(), userId),
    ]);
  } catch (error) {
    // Another identical request may have inserted the same ID after our read.
    const raced = await db.prepare("SELECT * FROM jobs WHERE id = ?").bind(requestId).first<Job>();
    if (raced) return replayJob<T>(raced, userId, inputHash);
    throw error;
  }
  if (!results[1].results.length) {
    await db.prepare("UPDATE jobs SET status = 'failed' WHERE id = ? AND user_id = ?").bind(requestId, userId).run();
    const current = await account(userId);
    if (current.active_job) throw new ServiceError(409, "REQUEST_BUSY", "다른 요청이 끝난 뒤 다시 시도해주세요.");
    throw new ServiceError(402, "QUOTA_EXCEEDED", `오늘 무료 ${FREE_DAILY}회를 모두 사용했어요.`);
  }
  return null;
}
async function refund(userId: string, requestId: string) {
  const db = database();
  await db.batch([
    db.prepare("UPDATE jobs SET status = 'failed' WHERE id = ? AND user_id = ? AND status = 'pending'").bind(requestId, userId),
    db.prepare(REFUND_SQL).bind(userId, requestId),
  ]);
}
async function finishJob<T extends object>(userId: string, requestId: string, recordId: string, payload: T, write: D1PreparedStatement, requiresWrite = true) {
  const db = database();
  const result = await db.batch([
    write,
    db.prepare(`UPDATE jobs SET status = 'success', response_json = ?, conversation_id = ? WHERE id = ? AND user_id = ? AND status = 'pending' AND EXISTS (SELECT 1 FROM accounts WHERE user_id = ? AND active_job = ?) ${requiresWrite ? "AND changes() = 1" : ""}`).bind(JSON.stringify(payload), recordId, requestId, userId, userId, requestId),
    db.prepare(`${RELEASE_SQL} AND EXISTS (SELECT 1 FROM jobs WHERE id = ?2 AND user_id = ?1 AND status = 'success')`).bind(userId, requestId),
    db.prepare("SELECT * FROM accounts WHERE user_id = ?").bind(userId),
  ]);
  if (result[1].meta.changes !== 1) throw new ServiceError(409, "REQUEST_EXPIRED", "요청이 만료됐어요. 다시 시도해주세요.");
  const current = result[3].results[0] as Account | undefined;
  if (!current) throw new ServiceError(503, "STORAGE_UNAVAILABLE", "계정 정보를 불러올 수 없어요.");
  return { ...payload, usage: usageView(current) };
}
function finish(userId: string, requestId: string, record: Conversation, write: D1PreparedStatement) {
  return finishJob(userId, requestId, record.id, { conversation: record }, write);
}
async function savedVoice(userId:string):Promise<VoiceExample[]> {
  const rows=await database().prepare("SELECT id,text,created_at FROM voice_examples WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT ?").bind(userId,VOICE_LIMITS.examples).all<{id:string;text:string;created_at:number}>();
  return rows.results.map(row=>({id:row.id,text:row.text,createdAt:row.created_at}));
}
async function recentConversation(userId:string) {
  return await database().prepare(`SELECT c.id,c.title,p.name AS personName,c.updated_at AS updatedAt FROM conversations c
    LEFT JOIN people p ON p.id=c.person_id AND p.user_id=c.user_id WHERE c.user_id=? ORDER BY c.updated_at DESC,c.id DESC LIMIT 1`).bind(userId).first<{id:string;title:string;personName:string|null;updatedAt:number}>();
}
export async function dispatch(request: Request, parts: string[]) {
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new ServiceError(403, "INVALID_ORIGIN", "요청을 확인할 수 없어요.");
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new ServiceError(415, "INVALID_CONTENT", "요청 형식을 확인해주세요.");
    if (Number(request.headers.get("content-length") ?? 0) > (parts[0] === "screenshots" ? 2900000 : 64000)) throw new ServiceError(413, "INPUT_TOO_LONG", "대화 내용을 줄여주세요.");
  }
  const user = await getRequestUser(request);
  if (parts[0] === "me" && request.method === "GET") {
    return { authProvider: env.LOCAL_DEV_AUTH === "true" ? "local" : "google", aiMode: env.LOCAL_DEV_MOCK_AI === "true" ? "mock" : "live", recentConversation:user?await recentConversation(user.userId):null,user: user ? { name: user.displayName, email: user.email } : null, usage: user ? usageView(await account(user.userId)) : null, aiReady: Boolean(aiKey()), paymentsReady: TEMPORARY_BILLING || paymentsReady(), paymentMode: TEMPORARY_BILLING ? "demo" : paymentsReady() ? env.TOSS_CLIENT_KEY!.startsWith("test_") ? "test" : "live" : null };
  }
  if (!user) throw new ServiceError(401, "LOGIN_REQUIRED", "로그인 후 사용할 수 있어요.");
  const userId = user.userId, db = database();
  const url = new URL(request.url);
  let body: unknown = null;
  if (request.method !== "GET") {
    const raw = await request.text();
    if (raw.length > (parts[0] === "screenshots" ? 2800000 : 32000)) throw new ServiceError(413, "INPUT_TOO_LONG", "대화 내용을 줄여주세요.");
    try { body = JSON.parse(raw || "{}"); } catch { throw new ServiceError(400, "INVALID_INPUT", "입력 내용을 확인해주세요."); }
  }
  if(parts[0]==="voice") {
    const id=parts[1];
    if(parts.length===1 && request.method==="GET") return {examples:await savedVoice(userId)};
    if(parts.length===1 && request.method==="POST") {
      const input=z.object({id:idSchema,text:z.string().trim().min(1).max(VOICE_LIMITS.chars)}).strict().parse(body);
      const prior=await db.prepare("SELECT user_id,text FROM voice_examples WHERE id=?").bind(input.id).first<{user_id:string;text:string}>();
      if(prior&&(prior.user_id!==userId||prior.text!==input.text)) throw new ServiceError(409,"REQUEST_CONFLICT","저장 내용을 다시 확인해주세요.");
      const existing=await savedVoice(userId);
      if(existing.some(example=>example.text===input.text))return {examples:existing};
      await db.prepare(`INSERT INTO voice_examples(id,user_id,text,created_at) SELECT ?,?,?,?
        WHERE (SELECT COUNT(*) FROM voice_examples WHERE user_id=?) < ? ON CONFLICT DO NOTHING`).bind(input.id,userId,input.text,Date.now(),userId,VOICE_LIMITS.examples).run();
      const examples=await savedVoice(userId);
      if(!examples.some(example=>example.text===input.text))throw new ServiceError(409,"VOICE_FULL","말투 예시는 3개까지 저장할 수 있어요. 기존 예시를 지운 뒤 추가해주세요.");
      return {examples};
    }
    if(id&&parts.length===2&&request.method==="DELETE") {
      if(!idSchema.safeParse(id).success)throw new ServiceError(404,"NOT_FOUND","예시를 찾을 수 없어요.");
      const result=await db.prepare("DELETE FROM voice_examples WHERE id=? AND user_id=?").bind(id,userId).run();
      if(!result.meta.changes)throw new ServiceError(404,"NOT_FOUND","예시를 찾을 수 없어요.");
      return {examples:await savedVoice(userId)};
    }
  }
  if (parts[0] === "exports") {
    if (parts.length === 1) {
      if (request.method === "GET") return recordExportStatus(env.BUCKET, userId);
      if (request.method === "POST") { z.object({}).strict().parse(body); return createRecordExport(db, env.BUCKET, userId); }
      if (request.method === "DELETE") { z.object({}).strict().parse(body); return deleteRecordExport(env.BUCKET, userId); }
    }
    if (parts.length === 2 && parts[1] === "file" && request.method === "GET") return downloadRecordExport(env.BUCKET, userId);
  }
  if (parts[0] === "people") {
    const id=parts[1];
    if(!id && request.method==="GET") {
      const rows=await db.prepare("SELECT * FROM people WHERE user_id=? ORDER BY updated_at DESC LIMIT 100").bind(userId).all<PersonRow>();
      return {people:rows.results.map(personView)};
    }
    if(!id && request.method==="POST") {
      const input=personInput.parse(body);
      const now=Date.now(),newId=crypto.randomUUID();
      const added=await db.prepare("INSERT INTO people(id,user_id,name,relationship,notes,my_tone,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM people WHERE user_id=?) < 100").bind(newId,userId,input.name,input.relationship,input.notes,input.myTone,now,now,userId).run();
      if(added.meta.changes!==1) throw new ServiceError(400,"PEOPLE_LIMIT","사람은 100명까지 저장할 수 있어요.");
      return {person:personView(await ownedPerson(newId,userId))};
    }
    if(id && parts.length===2) {
      const person=await ownedPerson(id,userId);
      if(request.method==="GET") {
        const topics=await db.prepare("SELECT COALESCE(thread_id,id) AS id,title,MAX(updated_at) AS updatedAt FROM conversations WHERE user_id=? AND person_id=? GROUP BY COALESCE(thread_id,id) ORDER BY updatedAt DESC LIMIT 50").bind(userId,id).all<PersonTopic>();
        return {person:personView(person),topics:topics.results};
      }
      if((await account(userId)).active_job) throw new ServiceError(409,"REQUEST_IN_PROGRESS","작성 중인 답장이 끝난 뒤 변경해주세요.");
      if(request.method==="PATCH") {
        const input=personInput.parse(body);
        await db.prepare("UPDATE people SET name=?,relationship=?,notes=?,my_tone=?,updated_at=? WHERE id=? AND user_id=?").bind(input.name,input.relationship,input.notes,input.myTone,Date.now(),id,userId).run();
        return {person:personView(await ownedPerson(id,userId))};
      }
      if(request.method==="DELETE") {
        await db.batch([
          db.prepare("UPDATE jobs SET status='deleted',response_json=NULL,conversation_id=NULL WHERE user_id=? AND conversation_id IN (SELECT id FROM conversations WHERE user_id=? AND person_id=?)").bind(userId,userId,id),
          db.prepare("UPDATE conversations SET person_id=NULL,thread_id=NULL WHERE user_id=? AND person_id=?").bind(userId,id),
          db.prepare("DELETE FROM people WHERE id=? AND user_id=?").bind(id,userId),
        ]);
        return {ok:true};
      }
    }
  }
  if(parts[0]==="screenshots" && parts.length===1 && request.method==="POST") {
    const input=z.object({requestId:idSchema,image:z.string().max(2800000).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/)}).strict().parse(body);
    let imageBytes:string;
    try {imageBytes=atob(input.image.slice(input.image.indexOf(",")+1));}catch{throw new ServiceError(400,"INVALID_IMAGE","사진 파일을 다시 선택해주세요.");}
    if(imageBytes.length>2*1024*1024) throw new ServiceError(413,"INPUT_TOO_LONG","사진을 잘라서 다시 선택해주세요.");
    const isJpeg=input.image.startsWith("data:image/jpeg;")&&imageBytes.startsWith("\xff\xd8\xff");
    const isPng=input.image.startsWith("data:image/png;")&&imageBytes.startsWith("\x89PNG\r\n\x1a\n");
    const isWebp=input.image.startsWith("data:image/webp;")&&imageBytes.startsWith("RIFF")&&imageBytes.slice(8,12)==="WEBP";
    if(!isJpeg&&!isPng&&!isWebp) throw new ServiceError(400,"INVALID_IMAGE","JPG, PNG, WebP 사진을 선택해주세요.");
    const cached=await reserve<{reading:ScreenshotReading}>(userId,input.requestId,"screenshot",input,null);
    if(cached) return {...cached,usage:usageView(await account(userId))};
    try {
      const reading=await readScreenshot(aiKey(),model(),input.image);
      // Persist text only for request retries, never the uploaded image.
      return await finishJob(userId,input.requestId,input.requestId,{reading},db.prepare("SELECT 1"),false);
    } catch(error) {await refund(userId,input.requestId);throw error;}
  }
  if (parts[0] === "rewrites") {
    const id = parts[1];
    if (!id && request.method === "GET") {
      const before = Math.max(0, Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER));
      const rows = await db.prepare("SELECT * FROM text_revisions WHERE user_id=? AND created_at<? ORDER BY created_at DESC LIMIT 31").bind(userId, before).all<RewriteRow>();
      const items = rows.results.slice(0,30).map(row => ({ id: row.id, title: row.original.slice(0,32), preview: row.result_text.slice(0,90), createdAt: row.created_at, updatedAt: row.updated_at }));
      return { items, next: rows.results.length > 30 ? items.at(-1)!.createdAt : null };
    }
    if (!id && request.method === "POST") {
      const input = rewriteInput.parse(body);
      const cached = await reserve<{ revision: RewriteRecord }>(userId, input.requestId, "rewrite", { kind: "rewrite", ...input }, null);
      if (cached) return { ...cached, usage: usageView(await account(userId)) };
      try {
        const result = await refine(aiKey(), model(), "", "", input.original, input.feeling, input.tone);
        const now = Date.now();
        const revision: RewriteRecord = { id: crypto.randomUUID(), original: input.original, feeling: input.feeling, tone: input.tone, text: result.text, createdAt: now, updatedAt: now };
        return await finishJob(userId, input.requestId, revision.id, { revision }, db.prepare(`INSERT INTO text_revisions(id,user_id,original,feeling,tone,result_text,created_at,updated_at)
          SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE user_id=? AND active_job=?)`).bind(revision.id,userId,revision.original,revision.feeling,revision.tone,revision.text,now,now,userId,input.requestId));
      } catch (error) { await refund(userId, input.requestId); throw error; }
    }
    if (id && parts.length === 2) {
      if (!idSchema.safeParse(id).success) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
      const row = await db.prepare("SELECT * FROM text_revisions WHERE id=? AND user_id=?").bind(id,userId).first<RewriteRow>();
      if (!row) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
      if (request.method === "GET") return { revision: mapRewrite(row) };
      if (request.method === "PATCH") {
        const input = z.object({ text:z.string().trim().min(1).max(AI_LIMITS.draftChars) }).strict().parse(body);
        if ((await account(userId)).active_job) throw new ServiceError(409,"REQUEST_IN_PROGRESS","다듬기가 끝난 뒤 저장해주세요.");
        const updatedAt = Date.now();
        await db.prepare("UPDATE text_revisions SET result_text=?,updated_at=? WHERE id=? AND user_id=?").bind(input.text,updatedAt,id,userId).run();
        return { revision:{...mapRewrite(row),text:input.text,updatedAt} };
      }
      if (request.method === "DELETE") {
        if ((await account(userId)).active_job) throw new ServiceError(409, "REQUEST_IN_PROGRESS", "다듬기가 끝난 뒤 삭제해주세요.");
        await db.batch([db.prepare("UPDATE jobs SET status='deleted',response_json=NULL,conversation_id=NULL WHERE conversation_id=? AND user_id=? AND kind='rewrite'").bind(id,userId), db.prepare("DELETE FROM text_revisions WHERE id=? AND user_id=?").bind(id,userId)]);
        return { ok:true };
      }
    }
  }
  if (parts[0] === "judgments") {
    const id = parts[1];
    if (parts.length === 1 && request.method === "GET") {
      const before = Math.max(0, Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER));
      const rows = await db.prepare("SELECT id,source,created_at FROM judge_analyses WHERE user_id=? AND created_at<? ORDER BY created_at DESC LIMIT 31").bind(userId,before).all<Pick<JudgeRow,"id"|"source"|"created_at">>();
      return { items:rows.results.slice(0,30).map(row=>({id:row.id,title:"AI 판사",preview:row.source.slice(0,90),createdAt:row.created_at,updatedAt:row.created_at})), next:rows.results.length>30?rows.results[29].created_at:null };
    }
    if (parts.length === 1 && request.method === "POST") {
      const input = judgeInput.parse(body);
      if (!judgeMessages(input.source)) throw new ServiceError(400,"JUDGE_PARTICIPANTS","내 이름을 선택하고 두 사람의 대화를 넣어주세요.");
      const cached = await reserve<{ judgment: JudgeRecord }>(userId,input.requestId,"judge",{kind:"judge",...input},null);
      if (cached) return {...cached,usage:usageView(await account(userId))};
      try {
        const report=await judgeConversation(aiKey(),model(),input.source,input.relationship);
        const judgment:JudgeRecord={id:crypto.randomUUID(),source:input.source,rawSource:input.rawSource||input.source,relationship:input.relationship,report,createdAt:Date.now()};
        return await finishJob(userId,input.requestId,judgment.id,{judgment},db.prepare(`INSERT INTO judge_analyses(id,user_id,source,raw_source,relationship,report_json,created_at)
          SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE user_id=? AND active_job=?)`).bind(judgment.id,userId,judgment.source,judgment.rawSource,judgment.relationship,JSON.stringify(report),judgment.createdAt,userId,input.requestId));
      } catch (error) { await refund(userId,input.requestId); throw error; }
    }
    if (id && parts.length === 2) {
      const row=await db.prepare("SELECT * FROM judge_analyses WHERE id=? AND user_id=?").bind(id,userId).first<JudgeRow>();
      if (!row) throw new ServiceError(404,"NOT_FOUND","판단 기록을 찾을 수 없어요.");
      if (request.method === "GET") return {judgment:mapJudge(row)};
      if (request.method === "DELETE") {
        if ((await account(userId)).active_job) throw new ServiceError(409,"REQUEST_IN_PROGRESS","요청이 끝난 뒤 삭제해주세요.");
        await db.batch([db.prepare("UPDATE jobs SET status='deleted',response_json=NULL,conversation_id=NULL WHERE conversation_id=? AND user_id=? AND kind='judge'").bind(id,userId),db.prepare("DELETE FROM judge_analyses WHERE id=? AND user_id=?").bind(id,userId)]);
        return {ok:true};
      }
    }
  }
  if (parts[0] === "styles") {
    const id = parts[1];
    if (!id && request.method === "GET") {
      const before = Math.max(0, Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER));
      const rows = await db.prepare("SELECT id,target,source,created_at FROM style_analyses WHERE user_id=? AND created_at<? ORDER BY created_at DESC LIMIT 31").bind(userId, before).all<Pick<StyleRow, "id" | "target" | "source" | "created_at">>();
      const items = rows.results.slice(0, 30).map(row => ({ id: row.id, title: `${row.target}의 대화 스타일`, preview: row.source.slice(0,90), createdAt: row.created_at, updatedAt: row.created_at }));
      return { items, next: rows.results.length > 30 ? items.at(-1)!.createdAt : null };
    }
    if (!id && request.method === "POST") {
      const input = styleInput.parse(body);
      if (styleTargetMessages(input.source, input.target).join("").trim().length < 10) throw new ServiceError(400, "TARGET_NOT_FOUND", "대화 속 상대 이름을 선택해주세요. 상대가 쓴 내용이 10자 이상 필요해요.");
      const cached = await reserve<{ analysis: StyleRecord }>(userId, input.requestId, "style", { kind: "style", ...input }, null);
      if (cached) return { ...cached, usage: usageView(await account(userId)) };
      try {
        const report = await analyzeStyle(aiKey(), model(), input.source, input.target, input.relationship);
        const analysis: StyleRecord = { id: crypto.randomUUID(), source: input.source, rawSource:input.rawSource || input.source, target: input.target, relationship: input.relationship, report, createdAt: Date.now() };
        return await finishJob(userId, input.requestId, analysis.id, { analysis }, db.prepare(`INSERT INTO style_analyses(id,user_id,source,raw_source,target,relationship,report_json,created_at)
          SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE user_id=? AND active_job=?)`).bind(analysis.id, userId, analysis.source, analysis.rawSource, analysis.target, analysis.relationship, JSON.stringify(report), analysis.createdAt, userId, input.requestId));
      } catch (error) { await refund(userId, input.requestId); throw error; }
    }
    if (id && parts.length === 2) {
      if (!idSchema.safeParse(id).success) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
      const row = await db.prepare("SELECT * FROM style_analyses WHERE id=? AND user_id=?").bind(id,userId).first<StyleRow>();
      if (!row) throw new ServiceError(404, "NOT_FOUND", "기록을 찾을 수 없어요.");
      if (request.method === "GET") return { analysis: mapStyle(row) };
      if (request.method === "DELETE") {
        if ((await account(userId)).active_job) throw new ServiceError(409, "REQUEST_IN_PROGRESS", "분석이 끝난 뒤 삭제해주세요.");
        await db.batch([
          db.prepare("UPDATE jobs SET status='deleted',response_json=NULL,conversation_id=NULL WHERE conversation_id=? AND user_id=? AND kind='style'").bind(id,userId),
          db.prepare("DELETE FROM style_analyses WHERE id=? AND user_id=?").bind(id,userId),
        ]);
        return { ok: true };
      }
    }
  }
  if (parts[0] === "conversations") {
    const id = parts[1];
    if (!id && request.method === "GET") {
      const before = Math.max(0, Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER));
      const rows = await db.prepare("SELECT id,title,source,created_at,updated_at FROM conversations WHERE user_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT 31").bind(userId, before).all<{id: string; title: string; source: string; created_at: number; updated_at: number}>();
      const items = rows.results.slice(0, 30).map(row => ({ id: row.id, title: row.title, preview: row.source.slice(0, 90), createdAt: row.created_at, updatedAt: row.updated_at }));
      return { items, next: rows.results.length > 30 ? items.at(-1)!.createdAt : null };
    }
    if (!id && request.method === "POST") {
      const input = generationInput.parse(body);
      const person=input.personId ? await ownedPerson(input.personId,userId) : null;
      if(input.threadId && !person) throw new ServiceError(400,"INVALID_TOPIC","이야기를 이어갈 사람을 선택해주세요.");
      let previous:ReturnType<typeof recentReplyContext>=[];
      if(input.threadId) {
        const rows=await db.prepare("SELECT * FROM conversations WHERE user_id=? AND person_id=? AND COALESCE(thread_id,id)=? ORDER BY updated_at DESC LIMIT 2").bind(userId,input.personId,input.threadId).all<RecordRow>();
        if(!rows.results.length) throw new ServiceError(404,"NOT_FOUND","이전 이야기를 찾을 수 없어요. 새 이야기로 시작해주세요.");
        previous=recentReplyContext(rows.results);
      }
      const cached = await reserve(userId, input.requestId, "recommend", input, null);
      if (cached) return { ...cached, usage: usageView(await account(userId)) };
      try {
        const voice=await savedVoice(userId);
        const result = await recommend(aiKey(), model(), input.source, person?.relationship || input.relationship, {purpose:input.purpose,mustInclude:input.mustInclude,person:person?{notes:person.notes,myTone:person.my_tone}:undefined,previous,voiceExamples:voice.map(example=>example.text)});
        const now = Date.now();
        const record: Conversation = { personId:input.personId,threadId:input.threadId,purpose:input.purpose,mustInclude:input.mustInclude,id: crypto.randomUUID(), title: result.title, source: input.source, rawSource:input.rawSource || input.source, relationship: input.relationship, replies: result.replies, selectedIndex: null, feeling: "", tone: "", finalText: "", createdAt: now, updatedAt: now };
        record.threadId=record.personId ? record.threadId || record.id : null;
        record.relationship=person?.relationship || record.relationship;
        return await finish(userId, input.requestId, record, db.prepare(`INSERT INTO conversations (id,user_id,title,source,raw_source,relationship,replies_json,created_at,updated_at,person_id,thread_id,purpose,must_include)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM accounts WHERE user_id = ? AND active_job = ?)`)
          .bind(record.id, userId, record.title, record.source, record.rawSource, record.relationship, JSON.stringify(record.replies), now, now,record.personId,record.threadId,record.purpose,record.mustInclude, userId, input.requestId));
      } catch (error) { await refund(userId, input.requestId); throw error; }
    }
    if (id) {
      const row = await owned(id, userId);
      if (request.method === "GET" && parts.length===2) return { conversation: mapRecord(row) };
      if(parts[2]==="person" && request.method==="PATCH") {
        const input=z.object({personId:idSchema.nullable()}).strict().parse(body);
        if((await account(userId)).active_job) throw new ServiceError(409,"REQUEST_IN_PROGRESS","답장 작성 후 변경해주세요.");
        if(input.personId) await ownedPerson(input.personId,userId);
        await db.prepare("UPDATE conversations SET person_id=?,thread_id=? WHERE id=? AND user_id=?").bind(input.personId,input.personId?id:null,id,userId).run();
        return {conversation:mapRecord(await owned(id,userId))};
      }
      if(parts[2]==="check" && request.method==="POST") {
        const input=z.object({requestId:idSchema,text:z.string().trim().min(1).max(AI_LIMITS.draftChars)}).strict().parse(body);
        const cached=await reserve<{checks:import("@reply/shared/people").ExpressionCheck[]}>(userId,input.requestId,"check",{...input,id},id);
        if(cached) return {...cached,usage:usageView(await account(userId))};
        try {
          const result=await checkExpression(aiKey(),model(),row.source,input.text);
          return await finishJob(userId,input.requestId,id,result,db.prepare("UPDATE conversations SET checked_text=?,checks_json=? WHERE id=? AND user_id=? AND EXISTS(SELECT 1 FROM accounts WHERE user_id=? AND active_job=?)").bind(input.text,JSON.stringify(result.checks),id,userId,userId,input.requestId));
        }catch(error){await refund(userId,input.requestId);throw error;}
      }
      if (parts[2] === "refine" && request.method === "POST") {
        const input = refineInput.parse(body);
        const cached = await reserve(userId, input.requestId, "refine", { ...input, id }, id);
        if (cached) return { ...cached, usage: usageView(await account(userId)) };
        try {
          const replies = JSON.parse(row.replies_json) as Reply[];
          const result = await refine(aiKey(), model(), row.source, row.relationship, input.draftText || replies[input.selectedIndex].text, input.feeling, input.tone);
          const record: Conversation = { ...mapRecord(row), selectedIndex: input.selectedIndex, feeling: input.feeling, tone: input.tone, finalText: result.text, updatedAt: Date.now() };
          return await finish(userId, input.requestId, record, db.prepare(`UPDATE conversations SET selected_index=?,feeling=?,tone=?,final_text=?,updated_at=?
            WHERE id=? AND user_id=? AND EXISTS (SELECT 1 FROM accounts WHERE user_id=? AND active_job=?)`)
            .bind(record.selectedIndex, record.feeling, record.tone, record.finalText, record.updatedAt, id, userId, userId, input.requestId));
        } catch (error) { await refund(userId, input.requestId); throw error; }
      }
      if (request.method === "PATCH" && !parts[2]) {
        const input = patchInput.parse(body);
        if ((await account(userId)).active_job) throw new ServiceError(409, "REQUEST_IN_PROGRESS", "답장 생성 후 저장해주세요.");
        await db.prepare("UPDATE conversations SET selected_index=?,feeling=?,tone=?,final_text=?,updated_at=? WHERE id=? AND user_id=?")
          .bind(input.selectedIndex, input.feeling, input.tone, input.finalText, Date.now(), id, userId).run();
        return { conversation: mapRecord(await owned(id, userId)) };
      }
      if (request.method === "DELETE" && !parts[2]) {
        if ((await account(userId)).active_job) throw new ServiceError(409, "REQUEST_IN_PROGRESS", "답장 생성 후 삭제해주세요.");
        await db.batch([
          db.prepare("UPDATE jobs SET status='deleted',response_json=NULL,conversation_id=NULL WHERE conversation_id=? AND user_id=?").bind(id, userId),
          db.prepare("DELETE FROM conversations WHERE id=? AND user_id=?").bind(id, userId),
        ]);
        return { ok: true };
      }
    }
  }
  if (parts[0] === "billing" && request.method === "POST") {
    if (parts[1] === "temporary" && parts.length === 2 && TEMPORARY_BILLING) {
      const input = z.object({ requestId: idSchema, packId: z.string().max(20) }).strict().parse(body);
      const pack = TEMPORARY_CREDIT_PACKS.find(item => item.id === input.packId);
      if (!pack) throw new ServiceError(400, "INVALID_PACK", "충전할 금액을 다시 선택해주세요.");
      const readTicket = () => db.prepare("SELECT * FROM temporary_tickets WHERE id=?").bind(input.requestId).first<TicketRow>();
      const matches = (ticket: TicketRow) => ticket.user_id === userId && ticket.pack_id === pack.id;
      const prior = await readTicket();
      if (prior && !matches(prior)) throw new ServiceError(409, "REQUEST_CONFLICT", "다른 충전 요청이에요. 금액을 다시 선택해주세요.");
      await account(userId);
      await db.batch([
        db.prepare(GRANT_TEMPORARY_CREDITS_SQL).bind(pack.credits, userId, input.requestId),
        db.prepare(RECORD_TEMPORARY_TICKET_SQL).bind(input.requestId, userId, pack.id, pack.credits, pack.amount, Date.now()),
      ]);
      const ticket = await readTicket();
      if (!ticket || !matches(ticket)) throw new ServiceError(409, "REQUEST_CONFLICT", "충전 내역을 다시 확인해주세요.");
      return { ticket: { id: ticket.id, credits: ticket.credits, previewAmount: ticket.preview_amount, createdAt: ticket.created_at }, usage: usageView(await account(userId)) };
    }
    if (TEMPORARY_BILLING) throw new ServiceError(503, "PAYMENTS_NOT_CONFIGURED", "지금은 실제 청구 없는 임시 결제만 사용할 수 있어요.");
    if (!paymentsReady()) throw new ServiceError(503, "PAYMENTS_NOT_CONFIGURED", "이용권 결제는 준비 중이에요.");
    if (parts[1] === "order") {
      const id = `reply_${crypto.randomUUID().replaceAll("-", "")}`;
      await account(userId);
      await db.prepare("INSERT INTO orders (id,user_id,amount,credits,created_at) VALUES (?,?,?,?,?)").bind(id, userId, CREDIT_PACK.amount, CREDIT_PACK.credits, Date.now()).run();
      return { orderId: id, orderName: CREDIT_PACK.name, amount: CREDIT_PACK.amount, clientKey: env.TOSS_CLIENT_KEY, customerKey: `user_${await hash(userId)}` };
    }
    if (parts[1] === "confirm") {
      const input = z.object({ orderId: z.string().min(10).max(80), paymentKey: z.string().min(5).max(200), amount: z.number().int() }).parse(body);
      const order = await db.prepare("SELECT * FROM orders WHERE id=? AND user_id=?").bind(input.orderId, userId).first<Order>();
      if (!order || order.amount !== input.amount) throw new ServiceError(400, "PAYMENT_MISMATCH", "주문 금액을 확인할 수 없어요.");
      if (order.status === "paid") {
        if (order.payment_key !== input.paymentKey) throw new ServiceError(409, "PAYMENT_MISMATCH", "결제 정보를 확인해주세요.");
        return { ok: true, usage: usageView(await account(userId)) };
      }
      let paymentResponse: Response;
      try {
        paymentResponse = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
          method: "POST", signal: AbortSignal.timeout(20000),
          headers: { Authorization: `Basic ${btoa(`${env.TOSS_SECRET_KEY}:`)}`, "Content-Type": "application/json", "Idempotency-Key": order.id },
          body: JSON.stringify({ paymentKey: input.paymentKey, orderId: order.id, amount: order.amount }),
        });
      } catch { throw new ServiceError(502, "PAYMENT_PENDING", "결제 확인을 다시 시도해주세요. 중복 충전되지 않아요."); }
      if (!paymentResponse.ok) {
        // Recover a payment already approved by the provider after a lost response.
        paymentResponse = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(input.paymentKey)}`, {
          signal: AbortSignal.timeout(15000), headers: { Authorization: `Basic ${btoa(`${env.TOSS_SECRET_KEY}:`)}` },
        });
        if (!paymentResponse.ok) throw new ServiceError(502, "PAYMENT_UNCONFIRMED", "결제 승인을 확인하지 못했어요. 다시 확인해주세요.");
      }
      const payment = await paymentResponse.json() as Record<string, unknown>;
      if (!verifyPayment(payment, order, input.paymentKey)) throw new ServiceError(400, "PAYMENT_MISMATCH", "승인된 결제 정보와 주문이 일치하지 않아요.");
      await db.batch([
        db.prepare("UPDATE accounts SET credits=credits+? WHERE user_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND user_id=? AND status='pending')").bind(order.credits, userId, order.id, userId),
        db.prepare("UPDATE orders SET status='paid',payment_key=?,paid_at=? WHERE id=? AND user_id=? AND status='pending'").bind(input.paymentKey, Date.now(), order.id, userId),
      ]);
      return { ok: true, usage: usageView(await account(userId)) };
    }
  }
  throw new ServiceError(404, "NOT_FOUND", "요청한 기능을 찾을 수 없어요.");
}
export async function handle(request: Request, parts: string[]) {
  const headers = { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" };
  try {
    const result = await dispatch(request, parts);
    return result instanceof Response ? result : Response.json(result, { headers });
  }
  catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "입력 내용을 확인해주세요.", code: "INVALID_INPUT" }, { status: 400, headers });
    if (error instanceof ServiceError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers });
    console.error("reply_request_failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "처리하지 못했어요. 잠시 후 다시 시도해주세요.", code: "SERVER_ERROR" }, { status: 500, headers });
  }
}
