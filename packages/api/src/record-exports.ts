import { ServiceError } from "./ai";

export const EXPORT_LIMITS = { rowsPerSection: 500, bytes: 8 * 1024 * 1024 } as const;
export type RecordExportInfo = { createdAt: number; bytes: number };

// Explicit columns exclude authentication IDs, payment keys and job caches.
const sections = [
  { name: "people", table: "people", columns: "id,name,relationship,notes,my_tone,created_at,updated_at" },
  { name: "conversations", table: "conversations", columns: "id,title,source,raw_source,person_id,thread_id,purpose,must_include,relationship,replies_json,selected_index,feeling,tone,final_text,checked_text,checks_json,created_at,updated_at" },
  { name: "styles", table: "style_analyses", columns: "id,source,raw_source,target,relationship,report_json,created_at" },
  { name: "judgments", table: "judge_analyses", columns: "id,source,raw_source,relationship,report_json,created_at" },
  { name: "revisions", table: "text_revisions", columns: "id,original,feeling,tone,result_text,created_at,updated_at" },
  { name: "voiceExamples", table: "voice_examples", columns: "id,text,created_at" },
  { name: "temporaryTickets", table: "temporary_tickets", columns: "id,pack_id,credits,preview_amount,created_at" },
  { name: "orders", table: "orders", columns: "id,amount,credits,status,created_at,paid_at" },
] as const;

function bucketOrFail(bucket: R2Bucket | undefined): R2Bucket {
  if (!bucket) throw new ServiceError(503, "FILE_STORAGE_UNAVAILABLE", "파일 저장소에 연결할 수 없어요.");
  return bucket;
}
async function objectKey(userId: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  const owner = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return `record-exports/${owner}/latest.json`;
}
function info(object: R2Object): RecordExportInfo {
  return { createdAt: object.uploaded.getTime(), bytes: object.size };
}
function readableRow(row: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => key.endsWith("_json") && typeof value === "string"
    ? [key.slice(0, -5), JSON.parse(value)] : [key, value]));
}
export async function createRecordExport(db: D1Database, binding: R2Bucket | undefined, userId: string) {
  const bucket = bucketOrFail(binding);
  // The extra row detects overflow; never silently return a partial archive.
  const batches = await db.batch<Record<string, unknown>>(sections.map(section =>
    db.prepare(`SELECT ${section.columns} FROM ${section.table} WHERE user_id=? ORDER BY id LIMIT ?`)
      .bind(userId, EXPORT_LIMITS.rowsPerSection + 1)));
  if (batches.some(batch => batch.results.length > EXPORT_LIMITS.rowsPerSection)) {
    throw new ServiceError(413, "EXPORT_TOO_LARGE", "한 번에 내보낼 수 있는 기록 수를 넘었어요.");
  }
  const records = Object.fromEntries(sections.map((section, index) => [section.name, batches[index].results.map(readableRow)]));
  const bytes = new TextEncoder().encode(JSON.stringify({ format: "dapjang-records", version: 1, exportedAt: new Date().toISOString(), ...records }, null, 2));
  if (bytes.byteLength > EXPORT_LIMITS.bytes) throw new ServiceError(413, "EXPORT_TOO_LARGE", "한 번에 내보낼 수 있는 파일 크기를 넘었어요.");
  try {
    const stored = await bucket.put(await objectKey(userId), bytes, { httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "private, no-store" } });
    if (!stored) throw new Error("R2 write not completed");
    return { file: info(stored) };
  } catch { throw new ServiceError(503, "FILE_SAVE_FAILED", "파일을 만들지 못했어요. 다시 시도해주세요."); }
}
export async function recordExportStatus(binding: R2Bucket | undefined, userId: string) {
  const bucket = bucketOrFail(binding);
  try {
    const object = await bucket.head(await objectKey(userId));
    return { file: object ? info(object) : null };
  } catch { throw new ServiceError(503, "FILE_STORAGE_UNAVAILABLE", "파일 정보를 불러올 수 없어요."); }
}
export async function downloadRecordExport(binding: R2Bucket | undefined, userId: string) {
  const bucket = bucketOrFail(binding);
  let object: R2ObjectBody | null;
  try { object = await bucket.get(await objectKey(userId)); }
  catch { throw new ServiceError(503, "FILE_STORAGE_UNAVAILABLE", "파일을 불러올 수 없어요."); }
  if (!object) throw new ServiceError(404, "EXPORT_NOT_FOUND", "내보낸 파일이 없어요. 먼저 파일을 만들어주세요.");
  return new Response(object.body, { headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": 'attachment; filename="dapjang-records.json"',
    "Content-Length": String(object.size), "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}
export async function deleteRecordExport(binding: R2Bucket | undefined, userId: string) {
  const bucket = bucketOrFail(binding);
  try { await bucket.delete(await objectKey(userId)); }
  catch { throw new ServiceError(503, "FILE_DELETE_FAILED", "파일을 지우지 못했어요. 다시 시도해주세요."); }
  return { ok: true };
}
