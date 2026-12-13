import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configurationIssues, deploymentIssues } from './cloudflare.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = resolve(root, 'apps/web');
function run(tool, args) {
 const file = resolve(root, `node_modules/${tool}`);
 const result = spawnSync(process.execPath, [file, ...args], { cwd: web, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' } });
 if (result.error || result.status !== 0) throw new Error(`Command failed (exit ${result.status ?? 'signal'})`);
}
const wrangler = args => run('wrangler/bin/wrangler.js', args);
function config() {
 const value = JSON.parse(readFileSync(resolve(web, 'wrangler.production.local.jsonc'), 'utf8'));
 const issues = configurationIssues(value);
 if (issues.length) throw new Error(issues.join('\n'));
 return value;
}
try {
 const command = process.argv[2];
 mkdirSync(resolve(web, '.wrangler'), { recursive: true });
 switch (command) {
  case 'dev': case 'dev-live':
   wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--config', 'wrangler.jsonc']);
   run('vite/bin/vite.js', ['--host', '127.0.0.1', '--port', '5182', '--mode', command === 'dev-live' ? 'live' : 'development']);break;
  case 'build': run('vite/bin/vite.js', ['build']);break;
  case 'migrate-local': wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--config', 'wrangler.jsonc']);break;
  case 'migrate-remote': config();wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '--config', 'wrangler.production.local.jsonc']);break;
  case 'deploy-check': config();console.log('Production configuration is structurally valid. Cloud resources have not been verified.');break;
  case 'deploy': {
   const expected = config();
   run('vite/bin/vite.js', ['build', '--mode', 'deploy']);
   const built = JSON.parse(readFileSync(resolve(web, 'dist/server/wrangler.json'), 'utf8'));
   if (deploymentIssues(expected, built).length) throw new Error('Refusing deployment: build configuration mismatch');
   wrangler(['deploy', '--config', 'dist/server/wrangler.json']);break;
  }
  default: throw new Error('Unknown workspace command');
 }
} catch (error) { console.error(error instanceof Error ? error.message : 'Command failed');process.exitCode = 1; }
