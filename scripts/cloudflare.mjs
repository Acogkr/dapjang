export function configurationIssues(config) {
 const issues = [];
 if (!/^[a-f0-9]{32}$/.test(config.account_id || '')) issues.push('Set your Cloudflare account_id.');
 if (config.main !== 'worker/cloudflare.ts') issues.push('Use worker/cloudflare.ts as the entry point.');
 if (config.assets?.binding !== 'ASSETS' || config.assets?.run_worker_first !== true) issues.push('Assets must run behind the Worker.');
 const db = config.d1_databases?.find(item => item.binding === 'DB');
 if (!db || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(db.database_id || '') || /^0{8}-/.test(db.database_id)) issues.push('Set a real D1 database_id.');
 if (db?.migrations_dir !== '../../packages/database/migrations') issues.push('Use the database workspace migrations.');
 if (!config.r2_buckets?.some(item => item.binding === 'BUCKET' && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(item.bucket_name))) issues.push('Set your R2 bucket.');
 const vars = config.vars || {};
 if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(vars.CF_ACCESS_TEAM_DOMAIN || '')) issues.push('Set the Access team domain.');
 if (!/^[a-f0-9]{64}$/.test(vars.CF_ACCESS_AUD || '')) issues.push('Set the Access audience.');
 if (!(vars.CF_ALLOWED_EMAILS || '').split(',').every(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) issues.push('Set allowed email addresses.');
 if (vars.DEPLOYMENT_TARGET !== 'cloudflare') issues.push('Set DEPLOYMENT_TARGET=cloudflare.');
 if (vars.LOCAL_DEV_AUTH === 'true' || vars.LOCAL_DEV_MOCK_AI === 'true') issues.push('Development flags cannot be enabled for production.');
 for (const key of ['OPENAI_API_KEY', 'TOSS_SECRET_KEY', 'GOOGLE_CLIENT_SECRET']) if (vars[key]) issues.push(`Store ${key} as a Worker secret, not vars.`);
 return issues;
}

export function deploymentIssues(expected, built) {
 const issues = [];
 if (built.name !== expected.name || built.account_id !== expected.account_id) issues.push('Worker account/name mismatch.');
 for (const key of ['DEPLOYMENT_TARGET','CF_ACCESS_TEAM_DOMAIN','CF_ACCESS_AUD','CF_ALLOWED_EMAILS']) {
  if (built.vars?.[key] !== expected.vars?.[key]) issues.push(`Production setting mismatch: ${key}`);
 }
 if (built.vars?.LOCAL_DEV_AUTH === 'true' || built.vars?.LOCAL_DEV_MOCK_AI === 'true') issues.push('Development mode cannot be deployed.');
 if (built.assets?.binding !== 'ASSETS' || built.assets?.run_worker_first !== true) issues.push('Authentication must run before assets.');
 const expectedDB = expected.d1_databases?.find(item=>item.binding==='DB');
 const builtDB = built.d1_databases?.find(item=>item.binding==='DB');
 if (!expectedDB || builtDB?.database_id !== expectedDB.database_id) issues.push('D1 deployment target mismatch.');
 const expectedBucket = expected.r2_buckets?.find(item=>item.binding==='BUCKET');
 const builtBucket = built.r2_buckets?.find(item=>item.binding==='BUCKET');
 if (!expectedBucket || builtBucket?.bucket_name !== expectedBucket.bucket_name) issues.push('R2 deployment target mismatch.');
 return issues;
}
