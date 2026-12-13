/** Development only. All calls are gated by the compile-time import.meta.env.DEV. */
export function developmentEnvironment(env: Cloudflare.Env, live = false): Cloudflare.Env {
 return { ...env,
  OPENAI_API_KEY: live ? env.OPENAI_API_KEY : "local-demo-not-an-api-key",
  LOCAL_DEV_AUTH: "true",
  LOCAL_DEV_MOCK_AI: live ? "false" : "true",
 };
}

/** Synthetic output for local UI/storage tests. Never contacts an AI provider. */
export const developmentProvider: typeof fetch = async (_input, init) => {
 const body = JSON.parse(String(init?.body));
 const prompt = typeof body.input === "string" ? JSON.parse(body.input) : {};
 const properties = body.text?.format?.schema?.properties ?? {};
 let result: unknown;
 if (properties.replies) result = { title: "로컬 예시", replies: [
  { label: "짧게", text: "오늘은 어려워. 다른 날로 정하자.", checks: [] },
  { label: "사정 설명", text: "오늘은 일정이 있어서 어려워. 미리 알려줬으면 좋겠어.", checks: [] },
  { label: "다음 일정", text: "다음에는 하루 전에 이야기해줘. 토요일은 어때?", checks: [] },
 ] };
 else if (properties.text) result = { text: prompt.selected || "로컬 예시 문장입니다." };
 else if (properties.observations) {
  const evidence = properties.observations.items.properties.evidence.enum[0];
  result = { summary: "로컬 테스트용 분석입니다.", observations: [{ title: "테스트 관찰", detail: "실제 AI의 판단이 아닙니다.", evidence }], tips: [{ title: "예시 답장", text: "원하는 방향을 구체적으로 말해보세요." }, { title: "의도 확인", text: "단정하기 전에 무엇을 뜻했는지 물어보세요." }], unknown: "실제 분석은 dev:live에서 확인하세요." };
 } else if (properties.factors) result = { status: "insufficient", summary: "로컬 테스트에서는 책임 비중을 판단하지 않습니다.", factors: [], selfConsideration: "테스트용 응답입니다.", otherConsideration: "테스트용 응답입니다.", missing: ["실제 분석은 dev:live로 실행하세요."], nextStep: "상대의 의도를 확인해보세요." };
 else if (properties.messages) result = { messages: [{ side: "left", text: "로컬 캡처 가져오기 예시입니다." }], note: "실제 OCR 결과가 아닙니다." };
 else result = { checks: [] };
 return Response.json({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify(result) }] }] });
};
export function developmentRequest(request: Request): Request | Response {
 const url = new URL(request.url);
 // Do not expose the local identity on a tunnel or LAN address.
 if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return new Response("Local development only", { status: 403 });
 if (["/auth/start", "/auth/logout", "/signin-with-chatgpt", "/signout-with-chatgpt"].includes(url.pathname)) return new Response(null, { status: 302, headers: { Location: "/" } });
 const headers = new Headers(request.headers);
 for (const name of [...headers.keys()]) if (name.startsWith("oai-authenticated-user-")) headers.delete(name);
 headers.delete("Cf-Access-Jwt-Assertion");headers.delete("Cookie");
 headers.set("oai-authenticated-user-id", "local-demo");
 headers.set("oai-authenticated-user-email", "demo@example.invalid");
 return new Request(request, { headers });
}
