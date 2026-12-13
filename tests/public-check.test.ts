import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const checker = new URL('../scripts/public-check.mjs', import.meta.url).pathname;

test('publication scan hides matched values and rejects a force-tracked local secret', t => {
 const folder=mkdtempSync(join(tmpdir(),'dapjang-public-test-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const synthetic=['sk','proj', 'x'.repeat(60)].join('-');
 const scan=()=>spawnSync(process.execPath,[checker,folder],{encoding:'utf8'});
 writeFileSync(join(folder,'source.js'),`const value = "${synthetic}";`);
 let result=scan();assert.equal(result.status,1);assert.match(result.stderr,/value hidden/);assert.ok(!result.stderr.includes(synthetic));
 writeFileSync(join(folder,'source.js'),'export const safe = true;');
 writeFileSync(join(folder,'.dev.vars'),`OPENAI_API_KEY=${synthetic}`);
 writeFileSync(join(folder,'.gitignore'),'.dev.vars\n');
 execFileSync('git',['init','--quiet',folder]);
 result=scan();assert.equal(result.status,0);
 execFileSync('git',['-C',folder,'add','-f','.dev.vars']);
 result=scan();assert.equal(result.status,1);assert.match(result.stderr,/private\/runtime file is tracked/);assert.ok(!result.stderr.includes(synthetic));
});
