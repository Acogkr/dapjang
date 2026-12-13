import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';

test('all migrations preserve existing records and raw pasted text can be kept independently',()=>{
 const db=new DatabaseSync(':memory:');
 const files=readdirSync(new URL('../packages/database/migrations/',import.meta.url)).filter(file=>file.endsWith('.sql')).sort();
 for(const file of files.slice(0,3))db.exec(readFileSync(new URL('../packages/database/migrations/'+file,import.meta.url),'utf8'));
 db.prepare('INSERT INTO conversations(id,user_id,title,source,replies_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run('old','owner','기존 대화','나: 안녕','[]',1,1);
 for(const file of files.slice(3))db.exec(readFileSync(new URL('../packages/database/migrations/'+file,import.meta.url),'utf8'));
 assert.equal(db.prepare('SELECT raw_source FROM conversations WHERE id=?').get('old')?.raw_source,'');
 const raw='[민수] [오전 10:00] 다음 주에 보자\n[수민] [오전 10:01] 좋아';
 db.prepare('UPDATE conversations SET raw_source=? WHERE id=?').run(raw,'old');
 const row=db.prepare('SELECT source,raw_source FROM conversations WHERE id=?').get('old');
 assert.equal(row?.source,'나: 안녕');assert.equal(row?.raw_source,raw);db.close();
});
test('rewrite ownership scopes reads and updates independently from original text',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../packages/database/migrations/0003_text_revisions.sql',import.meta.url),'utf8'));
 db.prepare('INSERT INTO text_revisions(id,user_id,original,result_text,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('revision','owner','미리 말해줘','미리 알려주면 좋겠어.',1,1);
 assert.equal(db.prepare('SELECT * FROM text_revisions WHERE id=? AND user_id=?').get('revision','other'),undefined);
 assert.equal(db.prepare('UPDATE text_revisions SET result_text=? WHERE id=? AND user_id=?').run('바뀜','revision','other').changes,0);
 assert.equal(db.prepare('UPDATE text_revisions SET result_text=? WHERE id=? AND user_id=?').run('다음엔 미리 알려줘.','revision','owner').changes,1);
 const row=db.prepare('SELECT original,result_text FROM text_revisions WHERE id=?').get('revision');
 assert.equal(row?.original,'미리 말해줘');assert.equal(row?.result_text,'다음엔 미리 알려줘.');db.close();
});
