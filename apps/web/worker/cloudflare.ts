import handler from "vinext/server/fetch-handler";
import { accessRequest } from "@reply/api/cloudflare-access";
import { withEnvironment } from "@reply/api/runtime";
import { handle } from "@reply/api/server";
import { developmentRequest, developmentEnvironment, developmentProvider } from "./development";

const cloudflareWorker = {
 async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
  // Vite removes this branch and the fake provider from production bundles.
  const runtime = import.meta.env.DEV ? developmentEnvironment(env, __REPLY_DEV_LIVE__) : env;
  const verified = import.meta.env.DEV && runtime.LOCAL_DEV_AUTH === "true"
   ? developmentRequest(request)
   : await accessRequest(request, runtime);
  if (verified instanceof Response) return verified;
  return withEnvironment(runtime, async () => {
   const pathname = new URL(verified.url).pathname;
   if (pathname.startsWith("/api/")) return handle(verified, pathname.slice(5).split("/"));
   if (env.ASSETS && ["GET", "HEAD"].includes(verified.method)) {
    const asset = await env.ASSETS.fetch(verified);
    if (asset.status !== 404) return asset;
    if (pathname.startsWith("/_next/static/")) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
   }
   return handler.fetch(verified, runtime, ctx);
  }, import.meta.env.DEV && runtime.LOCAL_DEV_MOCK_AI === "true" ? developmentProvider : undefined);
 },
};
export default cloudflareWorker;
