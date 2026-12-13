declare namespace Cloudflare {
 interface Env {
  ASSETS?: Fetcher;
  DB?: D1Database;
  BUCKET?: R2Bucket;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  TOSS_CLIENT_KEY?: string;
  TOSS_SECRET_KEY?: string;
  PAYMENTS_ENABLED?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ALLOWED_EMAILS?: string;
  LOCAL_DEV_AUTH?: string;
  LOCAL_DEV_MOCK_AI?: string;
 }
}
interface ImportMeta { readonly env: { readonly DEV: boolean }; }
declare const __REPLY_DEV_LIVE__: boolean;
