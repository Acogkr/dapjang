import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { z } from "zod";
import * as domain from "@reply/shared/domain";
import * as people from "@reply/shared/people";
import * as quota from "@reply/api/quota-sql";
import { AI_LIMITS } from "@reply/shared/ai-limits";
import { createPendingRequests } from "@reply/shared/pending-requests";

type Binding = string | number | bigint | null;
type Row = Record<string, unknown>;
type Input = { requestId: string; original: string; feeling: string; tone: "" };
type RewriteResponse = { revision: { id: string; text: string }; usage: { freeRemaining: number } };
type RequestError = Error & { status: number; code: string };

class MockServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

// Load the real route without importing Cloudflare, authentication or a provider.
// Any unexpected dependency or direct fetch fails closed inside this sandbox.
function evaluate(source: string, dependencies: Record<string, unknown> = {}) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const loadedModule = { exports: {} as unknown };
  const require = (name: string) => {
    if (!Object.hasOwn(dependencies, name)) throw new Error(`Unmocked retry-test dependency: ${name}`);
    return dependencies[name];
  };
  const noNetwork = () => { throw new Error("Retry regression tests must not use the network"); };
  new Function("require", "module", "exports", "fetch", code)(require, loadedModule, loadedModule.exports, noNetwork);
  return loadedModule.exports;
}

function fixture(t: TestContext) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  for (const file of ["0000_sleepy_the_professor.sql", "0001_slimy_blue_shield.sql", "0003_text_revisions.sql"]) {
    sql.exec(readFileSync(new URL(`../packages/database/migrations/${file}`, import.meta.url), "utf8"));
  }
  const userId = "retry-regression-user";
  sql.prepare("INSERT INTO accounts(user_id,day_key) VALUES(?,?)").run(userId, domain.koreaDay());

  // D1 batch is atomic; the adapter executes real SQL, including RETURNING.
  class Statement {
    query: string;
    values: Binding[];
    constructor(query: string, values: Binding[] = []) { this.query = query; this.values = values; }
    bind(...values: Binding[]) { return new Statement(this.query, values); }
    async first() { return sql.prepare(this.query).get(...this.values) ?? null; }
    execute() {
      const statement = sql.prepare(this.query);
      if (/^\s*SELECT\b/i.test(this.query) || /\bRETURNING\b/i.test(this.query)) {
        const results = statement.all(...this.values);
        return { results, meta: { changes: Number(sql.prepare("SELECT changes() AS n").get()!.n) } };
      }
      return { results: [], meta: { changes: Number(statement.run(...this.values).changes) } };
    }
    async all() { return this.execute(); }
    async run() { return this.execute(); }
  }
  const DB = {
    prepare: (query: string) => new Statement(query),
    async batch(statements: Statement[]) {
      sql.exec("BEGIN");
      try { const results = statements.map(statement => statement.execute()); sql.exec("COMMIT"); return results; }
      catch (error) { sql.exec("ROLLBACK"); throw error; }
    },
  };
  let calls = 0;
  let provider = async (original: string) => ({ text: `다듬은 문장: ${original}` });
  const ai = {
    ServiceError: MockServiceError,
    async refine(_key: string, _model: string, _source: string, _relationship: string, original: string) {
      calls++;
      return provider(original);
    },
  };
  const server = evaluate(readFileSync(new URL("../packages/api/src/server.ts", import.meta.url), "utf8"), {
    "./runtime": { env: { DB, OPENAI_API_KEY: "retry-test-placeholder-never-sent" } },
    "./auth": { getRequestUser: async () => ({ userId, displayName: "QA", email: "qa@example.invalid", fullName: null }) },
    zod: { z }, "./ai": ai, "@reply/shared/ai-limits": { AI_LIMITS }, "@reply/shared/domain": domain, "./quota-sql": quota,
    "@reply/shared/people": people, "@reply/shared/style-input": {}, "@reply/shared/judge-input": {}, "./ticket-sql": {}, "./record-exports": {},
  }) as { dispatch(request: Request, parts: string[]): Promise<RewriteResponse> };

  return {
    setProvider(next: typeof provider) { provider = next; },
    calls: () => calls,
    input(original = "다음에는 미리 알려주면 좋겠어."): Input {
      return { requestId: crypto.randomUUID(), original, feeling: "", tone: "" };
    },
    post(input: Input) {
      return server.dispatch(new Request("https://retry-test.invalid/api/rewrites", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      }), ["rewrites"]);
    },
    account: () => ({ ...sql.prepare("SELECT free_used,credits,temporary_credits,active_job FROM accounts WHERE user_id=?").get(userId) }) as Row,
    job: (id: string) => ({ ...sql.prepare("SELECT status FROM jobs WHERE id=?").get(id) }) as Row,
    revisions: () => Number(sql.prepare("SELECT COUNT(*) AS n FROM text_revisions").get()!.n),
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function hasCode(code: string, status = 409) {
  return (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal((error as RequestError).status, status);
    assert.equal((error as RequestError).code, code);
    return true;
  };
}

type RetryClient = {
  ApiError: new (message: string, status: number, code: string) => RequestError;
  requestId(signature: string): Promise<string>;
  clearFailedRequest(error: unknown): void;
};

// Exercise the existing client ID policy itself, not a copy of that policy.
// AST extraction avoids mounting the UI or running its profile/history effects.
function retryClient(): RetryClient {
  const source = ts.createSourceFile("reply-app.tsx", readFileSync(new URL("../apps/web/app/reply-app.tsx", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map<string, string>();
  function visit(node: ts.Node) {
    if ((ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name && ["ApiError", "requestId", "clearFailedRequest"].includes(node.name.text)) {
      declarations.set(node.name.text, node.getText(source));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const name of ["ApiError", "requestId", "clearFailedRequest"]) assert.ok(declarations.has(name), `Missing client retry declaration: ${name}`);
  return evaluate(`const pending = require("pending-requests").createPendingRequests(() => { throw new Error("Storage unavailable in this policy test"); });
const profile = { user: { email: "qa@example.invalid" } };
${[...declarations.values()].join("\n")}
module.exports = { ApiError, requestId, clearFailedRequest };`, { "pending-requests": { createPendingRequests } }) as RetryClient;
}

test("the same pending request keeps its ID, runs one provider call and replays its completed result", async t => {
  const h = fixture(t), entered = deferred<void>(), result = deferred<{ text: string }>();
  h.setProvider(async () => { entered.resolve(); return result.promise; });
  const input = h.input(), first = h.post(input);
  let completed!: RewriteResponse;
  await entered.promise;
  try {
    await assert.rejects(h.post(input), hasCode("REQUEST_IN_PROGRESS"));
    assert.equal(h.job(input.requestId).status, "pending");
    assert.equal(h.calls(), 1);
    assert.equal(h.account().free_used, 1);
    assert.equal(h.account().active_job, input.requestId);
    assert.equal(h.revisions(), 0);
  } finally {
    result.resolve({ text: "일정은 미리 알려주면 좋겠어." });
    completed = await first;
  }
  assert.equal((await h.post(input)).revision.id, completed.revision.id);
  assert.equal(h.job(input.requestId).status, "success");
  assert.equal(h.calls(), 1);
  assert.equal(h.account().free_used, 1);
  assert.equal(h.account().active_job, null);
  assert.equal(h.revisions(), 1);
});

test("a failed request returns REQUEST_FAILED, refunds once and permits the same input with a fresh ID", async t => {
  const h = fixture(t), client = retryClient(), input = h.input();
  const signature = JSON.stringify({ kind: "rewrite", original: input.original, feeling: input.feeling, tone: input.tone });
  input.requestId = await client.requestId(signature);
  const before = h.account();
  h.setProvider(async () => { throw new MockServiceError(502, "AI_UNAVAILABLE", "Isolated provider failure"); });
  await assert.rejects(h.post(input), hasCode("AI_UNAVAILABLE", 502));
  assert.deepEqual(h.account(), before);
  assert.equal(h.job(input.requestId).status, "failed");
  await assert.rejects(h.post(input), hasCode("REQUEST_FAILED"));
  await assert.rejects(h.post(input), hasCode("REQUEST_FAILED"));
  assert.deepEqual(h.account(), before);
  assert.equal(h.calls(), 1);
  assert.equal(h.revisions(), 0);

  client.clearFailedRequest(new client.ApiError("새 요청으로 다시 시도", 409, "REQUEST_FAILED"));
  const next = { ...input, requestId: await client.requestId(signature) };
  assert.notEqual(next.requestId, input.requestId);
  h.setProvider(async () => ({ text: "다음에는 미리 알려줘." }));
  await h.post(next);
  assert.equal(h.job(next.requestId).status, "success");
  assert.equal(h.calls(), 2);
  assert.equal(h.account().free_used, 1);
  assert.equal(h.account().active_job, null);
  assert.equal(h.revisions(), 1);
});

test("another active request returns REQUEST_BUSY and a fresh ID succeeds after the account is released", async t => {
  const h = fixture(t), client = retryClient(), entered = deferred<void>(), result = deferred<{ text: string }>();
  const active = h.input("먼저 진행하는 요청의 문장이야.");
  h.setProvider(async original => {
    if (original === active.original) { entered.resolve(); return result.promise; }
    return { text: "재시도한 문장" };
  });
  const running = h.post(active);
  await entered.promise;
  const signature = "unchanged-second-rewrite-input";
  const blocked = { ...h.input(), requestId: await client.requestId(signature) };
  try {
    await assert.rejects(h.post(blocked), hasCode("REQUEST_BUSY"));
    assert.equal(h.job(blocked.requestId).status, "failed");
    assert.equal(h.job(active.requestId).status, "pending");
    assert.equal(h.account().active_job, active.requestId);
    assert.equal(h.account().free_used, 1);
    assert.equal(h.calls(), 1);
  } finally {
    result.resolve({ text: "먼저 요청한 문장의 결과" });
    await running;
  }
  await assert.rejects(h.post(blocked), hasCode("REQUEST_FAILED"));
  assert.equal(h.calls(), 1);
  client.clearFailedRequest(new client.ApiError("다른 요청을 처리 중", 409, "REQUEST_BUSY"));
  const next = { ...blocked, requestId: await client.requestId(signature) };
  assert.notEqual(next.requestId, blocked.requestId);
  await h.post(next);
  assert.equal(h.calls(), 2);
  assert.equal(h.account().free_used, 2);
  assert.equal(h.account().active_job, null);
  assert.equal(h.revisions(), 2);
});

test("the client preserves IDs for network uncertainty, invalid responses and a genuinely pending request", async () => {
  for (const { status, code } of [
    { status: 0, code: "NETWORK_ERROR" },
    { status: 502, code: "INVALID_RESPONSE" },
    { status: 409, code: "REQUEST_IN_PROGRESS" },
    { status: 500, code: "SERVER_ERROR" },
    { status: 503, code: "STORAGE_UNAVAILABLE" },
  ]) {
    const client = retryClient(), id = await client.requestId("same payload");
    client.clearFailedRequest(new client.ApiError("Retry safely", status, code));
    assert.equal(await client.requestId("same payload"), id, code);
  }
});

test("the client releases IDs for REQUEST_FAILED and REQUEST_BUSY without needing an input edit", async () => {
  for (const code of ["REQUEST_FAILED", "REQUEST_BUSY"]) {
    const client = retryClient(), id = await client.requestId("same payload");
    client.clearFailedRequest(new client.ApiError("Start a fresh attempt", 409, code));
    const replacement = await client.requestId("same payload");
    assert.notEqual(replacement, id, code);
    assert.equal(await client.requestId("same payload"), replacement);
  }
});
