import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = new URL('../apps/web/dist/', import.meta.url);
const forbidden = ['local-demo-not-an-api-key', 'demo@example.invalid', 'developmentProvider'];
const clientOnly = ['api.openai.com/v1/responses', 'CF_ACCESS_AUD', 'CF_ALLOWED_EMAILS', 'OPENAI_API_KEY', 'TOSS_SECRET_KEY'];
function walk(path, isClient) {
 for (const item of readdirSync(path, {withFileTypes:true})) {
  const file = resolve(path,item.name);
  if (item.isDirectory()) walk(file,isClient);
  else if (file.endsWith('.js')) {
   const text=readFileSync(file,'utf8');
   for (const marker of [...forbidden,...(isClient?clientOnly:[])]) if(text.includes(marker)) throw new Error(`Development/server-only code leaked into build: ${item.name}`);
  }
 }
}
walk(new URL('client/',root).pathname,true);
walk(new URL('server/',root).pathname,false);
console.log('Build isolation passed: no local identity/fake provider in production; no provider/auth configuration in browser JS.');
