import test from "node:test";
import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { accessRequest } from "@reply/api/cloudflare-access";
import { configurationIssues, deploymentIssues } from "../scripts/cloudflare.mjs";

const config = { CF_ACCESS_TEAM_DOMAIN: "test-dapjang.cloudflareaccess.com", CF_ACCESS_AUD: "a".repeat(64), CF_ALLOWED_EMAILS: "owner@example.invalid" };
const issuer = `https://${config.CF_ACCESS_TEAM_DOMAIN}`;
const pair = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: "qa" }] });
async function token(overrides: Record<string, unknown> = {}, key = pair.privateKey) {
  return new SignJWT({ type: "app", email: "owner@example.invalid", sub: "verified-user", iss: issuer, aud: config.CF_ACCESS_AUD, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60, ...overrides }).setProtectedHeader({ alg: "RS256", kid: "qa" }).sign(key);
}
async function request(jwt: string, path = "/api/exports", headers: Record<string, string> = {}) {
  return accessRequest(new Request(`https://app.example.invalid${path}`, { headers: { Cookie: `__Host-dapjang_session=${jwt}`, ...headers } }), config, keys);
}

test("standalone Worker replaces forged identity headers with verified Access identity", async () => {
  const result = await request(await token(), "/api/exports", { "oai-authenticated-user-id": "victim", "oai-authenticated-user-email": "victim@example.invalid", "oai-authenticated-user-full-name": "forged" });
  assert.ok(result instanceof Request);
  assert.equal(result.headers.get("oai-authenticated-user-id"), "cf-access:verified-user");
  assert.equal(result.headers.get("oai-authenticated-user-email"), "owner@example.invalid");
  assert.equal(result.headers.get("oai-authenticated-user-full-name"), null);
  assert.equal(result.headers.get("Cf-Access-Jwt-Assertion"), null);
});

test("missing configuration, missing token and disallowed users fail closed", async () => {
  const raw = new Request("https://app.example.invalid/api/exports", { headers: { "oai-authenticated-user-id": "victim", "oai-authenticated-user-email": "victim@example.invalid" } });
  assert.equal((await accessRequest(raw, {}) as Response).status, 503);
  assert.equal((await accessRequest(raw, config) as Response).status, 401);
  assert.equal((await request(await token({ email: "other@example.invalid" })) as Response).status, 403);
});

test("signature, issuer, audience, expiry, future validity and required identity are checked", async () => {
  const foreign = await generateKeyPair("RS256");
  assert.equal((await request(await token({}, foreign.privateKey)) as Response).status, 401);
  for (const claims of [{ iss: "https://evil.invalid" }, { aud: "b".repeat(64) }, { exp: 1 }, { nbf: Math.floor(Date.now() / 1000) + 600 }, { sub: "" }, { email: null }, { type: "service" }]) {
    assert.equal((await request(await token(claims)) as Response).status, 401);
  }
  assert.equal((await request("not-a-jwt") as Response).status, 401);
});

test("public lobby, assets and profile remain anonymous with no, expired or forged credentials", async () => {
  for (const path of ["/", "/_next/static/app.js", "/api/me"]) {
    for (const jwt of ["", "invalid", await token({ exp: 1 })]) {
      const result = await request(jwt, path, { "oai-authenticated-user-id": "victim", "oai-authenticated-user-email": "victim@example.invalid", "Cf-Access-Jwt-Assertion": await token() });
      assert.ok(result instanceof Request);
      assert.equal(result.headers.get("oai-authenticated-user-id"), null);
      assert.equal(result.headers.get("oai-authenticated-user-email"), null);
      assert.equal(result.headers.get("Cf-Access-Jwt-Assertion"), null);
      assert.equal(result.headers.get("Cookie"), null);
    }
    assert.ok(await accessRequest(new Request(`https://app.example.invalid${path}`), {}) instanceof Request);
  }
  const jwt = await token();
  assert.equal((await request("", "/api/exports", { Cookie: `CF_Authorization=${jwt}`, "Cf-Access-Jwt-Assertion": jwt }) as Response).status, 401);
  assert.equal((await request(jwt, "/api/exports", { Cookie: `__Host-dapjang_session=${jwt}; __Host-dapjang_session=${jwt}` }) as Response).status, 401);
});

async function startLogin(destination = "/") {
  const response = await request("", `/auth/start?return_to=${encodeURIComponent(destination)}`) as Response;
  assert.equal(response.status, 302);
  assert.match(response.headers.get("Cache-Control")!, /no-store/);
  const location = new URL(response.headers.get("Location")!, "https://app.example.invalid");
  const intentCookie = response.headers.getSetCookie()[0];
  assert.match(intentCookie, /Max-Age=600; Secure; HttpOnly; SameSite=Lax/);
  return { location, intent: intentCookie.split(";")[0] };
}

test("login intent and signed Access callback establish a bounded secure app session", async () => {
  const { location, intent } = await startLogin("/?tab=reply");
  const jwt = await token();
  const response = await accessRequest(new Request(location, { headers: { Cookie: intent, "Cf-Access-Jwt-Assertion": jwt } }), config, keys) as Response;
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), "/?tab=reply");
  const session = response.headers.getSetCookie().find(value => value.startsWith("__Host-dapjang_session="))!;
  assert.match(session, /Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax/);
  assert.ok(Number(session.match(/Max-Age=(\d+)/)![1]) <= 60);
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith("__Host-dapjang_login=; Path=/; Max-Age=0")));
  const verified = await request("", "/api/exports", { Cookie: session.split(";")[0] });
  assert.ok(verified instanceof Request);
  assert.equal(verified.headers.get("oai-authenticated-user-id"), "cf-access:verified-user");
  assert.equal(verified.headers.get("Cookie"), null);
});

test("callback rejects missing or mismatched login intent and invalid Access tokens", async () => {
  const { location, intent } = await startLogin();
  for (const headers of [
    { Cookie: "", "Cf-Access-Jwt-Assertion": await token() },
    { Cookie: intent.replace(/.$/, "x"), "Cf-Access-Jwt-Assertion": await token() },
    { Cookie: intent, "Cf-Access-Jwt-Assertion": "" },
    { Cookie: intent, "Cf-Access-Jwt-Assertion": await token({ email: "other@example.invalid" }) },
    { Cookie: intent, "Cf-Access-Jwt-Assertion": await token({ exp: 1 }) },
  ]) {
    const result = await accessRequest(new Request(location, { headers }), config, keys) as Response;
    assert.equal(result.headers.get("Location"), "/?auth_error=retry");
    assert.ok(result.headers.getSetCookie().every(value => value.includes("Max-Age=0")));
  }
  const missingState = await request(await token(), "/auth/login") as Response;
  assert.equal(missingState.headers.get("Location"), "/?auth_error=retry");
});

test("sign-in sanitizes return paths; logout clears app session and returns to public home", async () => {
  for (const destination of ["https://evil.invalid", "//evil.invalid", String.raw`/\evil.invalid`, "/signin-with-chatgpt", "/auth/start", "/cdn-cgi/access/logout", "/%61uth/start", "/%", "/api/exports", "/%2F/evil.invalid"]) {
    const { location } = await startLogin(destination);
    assert.equal(location.searchParams.get("return_to"), "/");
  }
  const jwt = await token();
  for (const path of ["/auth/logout", "/signout-with-chatgpt"]) {
    const response = await request(jwt, path) as Response;
    assert.equal(response.headers.get("Location"), "/");
    assert.equal(response.headers.getSetCookie().length, 2);
    assert.ok(response.headers.getSetCookie().every(value => value.includes("Max-Age=0")));
  }
  for (const path of ["/auth/start", "/auth/logout", "/signin-with-chatgpt", "/signout-with-chatgpt"]) {
    assert.equal((await request(jwt, path, { Origin: "https://evil.invalid" }) as Response).status, 403);
    assert.equal((await request(jwt, path, { "Sec-Fetch-Site": "cross-site" }) as Response).status, 403);
    assert.equal((await request(jwt, path, { purpose: "prefetch" }) as Response).status, 204);
    assert.equal((await accessRequest(new Request(`https://app.example.invalid${path}`, { method: "POST" }), config, keys) as Response).status, 405);
  }
});

test("deployment check blocks placeholder resources, missing Access and wrong Worker entry", () => {
  const ready = { account_id: "a".repeat(32), main: "worker/cloudflare.ts", assets: { binding: "ASSETS", run_worker_first: true }, d1_databases: [{ binding: "DB", database_id: "12345678-1234-1234-1234-123456789abc", migrations_dir: "../../packages/database/migrations" }], r2_buckets: [{ binding: "BUCKET", bucket_name: "dapjang-records" }], vars: { ...config, DEPLOYMENT_TARGET: "cloudflare" } };
  assert.deepEqual(configurationIssues(ready), []);
  assert.ok(configurationIssues({ ...ready, main: "worker/index.ts" }).length);
  assert.ok(configurationIssues({ ...ready, assets: {run_worker_first: true} }).length);
  assert.ok(configurationIssues({ ...ready, account_id: "" }).length);
  assert.ok(configurationIssues({ ...ready, vars: { DEPLOYMENT_TARGET: "cloudflare" } }).length);
  assert.ok(configurationIssues({ ...ready, d1_databases: [{ binding: "DB", database_id: "00000000-0000-4000-8000-000000000000", migrations_dir: "../../packages/database/migrations" }] }).length);
});

test('deployment rejects local auth, plaintext secrets and a build targeting another database', () => {
 const ready = { name:'demo', account_id:'a'.repeat(32), main:'worker/cloudflare.ts', assets:{binding:'ASSETS',run_worker_first:true}, d1_databases:[{binding:'DB',database_id:'12345678-1234-1234-1234-123456789abc',migrations_dir:'../../packages/database/migrations'}],r2_buckets:[{binding:'BUCKET',bucket_name:'demo-records'}],vars:{...config,DEPLOYMENT_TARGET:'cloudflare'} };
 assert.deepEqual(deploymentIssues(ready, ready),[]);
 assert.ok(configurationIssues({...ready,vars:{...ready.vars,LOCAL_DEV_AUTH:'true'}}).length);
 assert.ok(configurationIssues({...ready,vars:{...ready.vars,OPENAI_API_KEY:'isolated-test-placeholder'}}).length);
 assert.ok(deploymentIssues(ready,{...ready,d1_databases:[{binding:'DB',database_id:'another'}]}).length);
 assert.ok(deploymentIssues(ready,{...ready,vars:{...ready.vars,CF_ALLOWED_EMAILS:'other@example.invalid'}}).length);
 assert.ok(deploymentIssues(ready,{...ready,assets:{binding:'ASSETS',run_worker_first:false}}).length);
});
