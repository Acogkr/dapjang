import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url));
const excluded = new Set(['node_modules', '.git', '.next', '.vinext', '.wrangler', '.cloudflare', '.sites-runtime', 'dist', 'coverage']);
const local = path => /(^|\/)(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|[^/]+\.local\.jsonc?|[^/]+\.(?:sqlite|db)(?:-.*)?)$/.test(path) && !path.endsWith('.example');
const patterns = [
 ['OpenAI key', /sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{35,}/g],
 ['Google secret', /GOCSPX-[A-Za-z0-9_-]{20,}/g],
 ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,})/g],
 ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
 ['Bearer JWT', /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/g],
 ['Google client ID', /[0-9]{8,}-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com/g],
 ['Personal path', /\/Users\/[A-Za-z0-9_-]+\//g],
 ['Cloud account or zone ID', /["'](?:account_id|zone_id)["']\s*:\s*["'][a-f0-9]{32}["']/g],
];
const problems = [];
function inspect(path, label) {
 let text;try { text = readFileSync(path, 'utf8'); } catch { return; }
 if (text.includes('\0')) return;
 for (const [kind, regex] of patterns) {
  regex.lastIndex = 0;
  for (const match of text.matchAll(regex)) problems.push(`${label}:${text.slice(0, match.index).split('\n').length}: ${kind} (value hidden)`);
 }
 const assignment = /(?:["']?(?:OPENAI_API_KEY|GOOGLE_CLIENT_SECRET|TOSS_SECRET_KEY|CLOUDFLARE_API_TOKEN|CF_API_TOKEN)["']?)\s*[:=]\s*["']([^"'\n]+)["']/g;
 for (const match of text.matchAll(assignment)) {
  if (!/^(?:isolated-test-placeholder|retry-test-placeholder-never-sent|local-demo-not-an-api-key|test-unit-only-not-a-real-api-key)$/.test(match[1])) problems.push(`${label}: credential literal (value hidden)`);
 }
 const emails = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
 for (const match of text.matchAll(emails)) {
  const domain = match[0].split('@')[1];
  if (!domain.endsWith('.invalid') && !['example.com','example.org','example.net'].includes(domain)) problems.push(`${label}: personal email (value hidden)`);
 }
}
function walk(folder) {
 for (const item of readdirSync(folder, { withFileTypes: true })) {
  if (excluded.has(item.name)) continue;
  const path = resolve(folder, item.name), name = relative(root, path);
  if (local(name)) continue;
  if (lstatSync(path).isSymbolicLink()) { problems.push(`${name}: symlink outside publication boundary`);continue; }
  if (item.isDirectory()) walk(path);else inspect(path, name);
 }
}
walk(root);
let tracked = [];
try { tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean); } catch { /* a source export need not be a Git checkout */ }
for (const name of tracked) {
 if (local(name) || /(?:^|\/)(?:node_modules|dist|\.wrangler|\.sites-runtime|backups|private)\//.test(name)) problems.push(`${name}: private/runtime file is tracked`);
 if (local(name)) inspect(resolve(root, name), name);
}
if (problems.length) { console.error(problems.join('\n'));process.exitCode = 1; }
else console.log('Public-source scan passed. Secret values were not printed. Pattern scanning cannot guarantee detection of every secret.');
