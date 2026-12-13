import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type AccessConfig = {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ALLOWED_EMAILS?: string;
};
const keySets = new Map<string, JWTVerifyGetKey>();
const SESSION = "__Host-dapjang_session";
const INTENT = "__Host-dapjang_login";
const LOGIN = "/auth/login";
const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function denied(status: number, message: string) {
  return Response.json({ error: message, code: status === 401 ? "LOGIN_REQUIRED" : "AUTH_ERROR" }, { status, headers: noStore });
}
function cookie(name: string, value: string, age: number) {
  return `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
}
function readCookie(request: Request, name: string) {
  const matches = (request.headers.get("Cookie") || "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}
function redirect(destination: string, cookies: string[] = []) {
  const headers = new Headers({ ...noStore, Location: destination });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 302, headers });
}
function safeReturn(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\x00-\x1f]/.test(value)) return "/";
  try {
    const target = new URL(value, "https://app.local");
    const path = decodeURIComponent(target.pathname);
    if (target.origin !== "https://app.local" || path.startsWith("//") || path.includes("\\") || /^\/(?:auth|api|signin-with-chatgpt|signout-with-chatgpt|callback|cdn-cgi)(?:\/|$)/.test(path)) return "/";
    return `${target.pathname}${target.search}${target.hash}`;
  } catch { return "/"; }
}

/** Public lobby; Access protects only /auth/login, which establishes the app session. */
export async function accessRequest(request: Request, config: AccessConfig, testKeys?: JWTVerifyGetKey): Promise<Request | Response> {
  const url = new URL(request.url);
  const start = ["/auth/start", "/signin-with-chatgpt"].includes(url.pathname);
  const logout = ["/auth/logout", "/signout-with-chatgpt"].includes(url.pathname);
  const callback = url.pathname === LOGIN;
  const protectedApi = url.pathname.startsWith("/api/") && !(url.pathname === "/api/me" && request.method === "GET");

  // Strip browser-supplied gateway identity even for anonymous HTML and assets.
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) if (name.startsWith("oai-authenticated-user-")) headers.delete(name);
  headers.delete("Cf-Access-Jwt-Assertion");
  headers.delete("Cookie"); // Session/Access credentials never reach the app or asset handler.
  const anonymous = () => new Request(request, { headers });

  if (start || logout || callback) {
    if (request.method !== "GET") return denied(405, "지원하지 않는 요청이에요.");
    if (request.headers.has("next-router-prefetch") || /prefetch/i.test(`${request.headers.get("purpose") || ""} ${request.headers.get("sec-purpose") || ""}`)) return new Response(null, { status: 204, headers: noStore });
    if (!callback && ((request.headers.has("Origin") && request.headers.get("Origin") !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site")) return denied(403, "요청 출처를 확인해주세요.");
  }
  if (logout) return redirect("/", [cookie(SESSION, "", 0), cookie(INTENT, "", 0)]);

  const team = config.CF_ACCESS_TEAM_DOMAIN || "";
  const audience = config.CF_ACCESS_AUD || "";
  const allowed = (config.CF_ALLOWED_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const configured = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/.test(team) && /^[a-f0-9]{64}$/.test(audience) && allowed.length;
  if (!configured) {
    if (start || callback) return redirect("/?auth_error=unavailable", [cookie(INTENT, "", 0)]);
    return protectedApi ? denied(503, "로그인 설정이 아직 완료되지 않았어요.") : anonymous();
  }
  if (start) {
    const state = crypto.randomUUID();
    const query = new URLSearchParams({ state, return_to: safeReturn(url.searchParams.get("return_to")) });
    return redirect(`${LOGIN}?${query}`, [cookie(INTENT, state, 600)]);
  }
  const failedLogin = () => redirect("/?auth_error=retry", [cookie(INTENT, "", 0), cookie(SESSION, "", 0)]);
  if (callback) {
    const state = url.searchParams.get("state");
    if (!state || !/^[a-f0-9-]{36}$/.test(state) || state !== readCookie(request, INTENT)) return failedLogin();
  }
  // Access cookies or headers on public routes must not silently sign a user back in.
  const token = callback ? request.headers.get("Cf-Access-Jwt-Assertion") : readCookie(request, SESSION);
  if (!token) return callback ? failedLogin() : protectedApi ? denied(401, "로그인 후 사용할 수 있어요.") : anonymous();
  const issuer = `https://${team}`;
  try {
    let keys = testKeys || keySets.get(issuer);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), { timeoutDuration: 5_000 });
      keySets.set(issuer, keys);
    }
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["RS256"], issuer, audience, requiredClaims: ["sub", "email", "exp", "iat"],
    });
    if (typeof payload.sub !== "string" || !payload.sub || typeof payload.email !== "string" || payload.type !== "app") throw new Error("Invalid identity");
    const email = payload.email.trim().toLowerCase();
    if (!allowed.includes(email)) return callback ? failedLogin() : protectedApi ? denied(403, "이 사이트에 접근할 수 없는 계정이에요.") : anonymous();
    if (callback) {
      const age = Math.min(86400, Math.floor(payload.exp! - Date.now() / 1000));
      if (age <= 0) return failedLogin();
      return redirect(safeReturn(url.searchParams.get("return_to")), [cookie(SESSION, token, age), cookie(INTENT, "", 0)]);
    }
    headers.set("oai-authenticated-user-id", `cf-access:${payload.sub}`);
    headers.set("oai-authenticated-user-email", email);
    return new Request(request, { headers });
  } catch {
    // Expired sessions leave the lobby usable; APIs still fail closed.
    return callback ? failedLogin() : protectedApi ? denied(401, "로그인 후 다시 시도해주세요.") : anonymous();
  }
}
