#!/usr/bin/env node
/**
 * Vroomi Plus — 5-Second CEO Supporter Activation Script (Cloudflare D1)
 *
 * Safely activates, checks, or revokes 1-year Vroomi Plus (249 THB/yr)
 * in `plus_entitlements` after verifying a supporter's slip on LINE OA.
 *
 * Defaults to STAGING (`vroomi-db-staging`).
 * Production (`vroomi-db`) requires BOTH `--env production` AND `--confirm-production`.
 *
 * Examples:
 *   node scripts/activate-plus.mjs --sub 109876543210 --note "LINE OA slip 249 THB"
 *   node scripts/activate-plus.mjs --email driver@example.com --note "LINE OA slip 249 THB"
 *   node scripts/activate-plus.mjs --sub 109876543210 --status
 *   node scripts/activate-plus.mjs --sub 109876543210 --revoke --note "Refund requested"
 *   node scripts/activate-plus.mjs --sub 109876543210 --dry-run
 */
import { execFileSync } from 'node:child_process';

function parseArgs(argv) {
  const opts = {
    env: 'staging',
    days: 365,
    by: 'ceo-line-oa',
    note: 'Supporter 249 THB/yr (LINE OA verified)',
    confirmProduction: false,
    dryRun: false,
    status: false,
    revoke: false,
    sub: '',
    email: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; }
    else if (a === '--confirm-production') { opts.confirmProduction = true; }
    else if (a === '--dry-run') { opts.dryRun = true; }
    else if (a === '--status') { opts.status = true; }
    else if (a === '--revoke') { opts.revoke = true; }
    else if (a === '--env') { opts.env = String(argv[++i] || '').trim(); }
    else if (a === '--sub') { opts.sub = String(argv[++i] || '').trim(); }
    else if (a === '--email') { opts.email = String(argv[++i] || '').trim().toLowerCase(); }
    else if (a === '--days') { opts.days = Number(argv[++i]); }
    else if (a === '--by') { opts.by = String(argv[++i] || '').trim(); }
    else if (a === '--note') { opts.note = String(argv[++i] || '').trim(); }
    else { throw new Error(`Unknown option: ${a}`); }
  }
  return opts;
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runD1(dbName, envFlag, sql, { dryRun = false } = {}) {
  const args = ['wrangler', 'd1', 'execute', dbName, ...envFlag, '--remote', '--json', '--command', sql];
  if (dryRun) {
    console.log('\n[DRY RUN] Command:');
    console.log(`npx ${args.map(a => /\s|['"]/.test(a) ? JSON.stringify(a) : a).join(' ')}`);
    return null;
  }
  const out = execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return JSON.parse(out);
}

function usage() {
  console.log(`Usage:
  node scripts/activate-plus.mjs --sub <google_sub> [--env staging] [--days 365] [--note "..."] [--by "ceo-line-oa"]
  node scripts/activate-plus.mjs --email <google_email> [--env staging] [--days 365] [--note "..."]
  node scripts/activate-plus.mjs --sub <google_sub> --status [--env staging]
  node scripts/activate-plus.mjs --sub <google_sub> --revoke [--env staging] [--note "..."]

Safety:
  - Default environment is staging (vroomi-db-staging).
  - Production (vroomi-db) requires BOTH --env production AND --confirm-production.
  - Add --dry-run to preview the exact wrangler command without executing.`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.sub && !opts.email)) {
    usage();
    process.exit(opts.help ? 0 : 1);
  }
  if (!['staging', 'production'].includes(opts.env)) {
    throw new Error('--env must be "staging" or "production"');
  }
  if (opts.env === 'production' && !opts.confirmProduction && !opts.dryRun && !opts.status) {
    throw new Error('Refusing to write to Production D1 without explicit --confirm-production flag.');
  }
  if (!Number.isSafeInteger(opts.days) || opts.days < 1 || opts.days > 3650) {
    throw new Error('--days must be an integer between 1 and 3650');
  }
  if (opts.sub && !/^[A-Za-z0-9._:-]{3,128}$/.test(opts.sub)) {
    throw new Error('Invalid --sub format');
  }
  if (opts.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(opts.email)) {
    throw new Error('Invalid --email format');
  }

  const dbName = opts.env === 'production' ? 'vroomi-db' : 'vroomi-db-staging';
  const envFlag = opts.env === 'production' ? [] : ['--env', 'staging'];

  let sub = opts.sub;
  if (!sub && opts.email) {
    const lookupSql = `SELECT google_sub, email, name FROM user_sync WHERE lower(email) = ${sqlString(opts.email)} LIMIT 5;`;
    if (opts.dryRun) {
      runD1(dbName, envFlag, lookupSql, { dryRun: true });
      console.log('\n[DRY RUN] Pass --sub directly to preview the exact upsert SQL.');
      return;
    }
    const res = runD1(dbName, envFlag, lookupSql);
    const rows = res?.[0]?.results || [];
    if (rows.length === 0) {
      throw new Error(`No user found in ${dbName}.user_sync for email: ${opts.email}`);
    }
    if (rows.length > 1) {
      console.error('Multiple accounts matched email; specify --sub explicitly:', rows);
      process.exit(1);
    }
    sub = rows[0].google_sub;
    console.log(`Resolved email ${opts.email} -> google_sub=${sub}`);
  }

  const readSql = `SELECT google_sub, plan_status, trial_started_at, trial_expires_at, plus_expires_at, ai_daily_count, ai_daily_date, ai_total_count, activated_by, note, updated_at FROM plus_entitlements WHERE google_sub = ${sqlString(sub)};`;

  if (opts.status) {
    const res = runD1(dbName, envFlag, readSql, { dryRun: opts.dryRun });
    if (res) console.log(JSON.stringify(res?.[0]?.results || [], null, 2));
    return;
  }

  const sql = opts.revoke
    ? `UPDATE plus_entitlements SET plan_status = 'free', plus_expires_at = NULL, activated_by = ${sqlString(opts.by)}, note = ${sqlString(opts.note)}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE google_sub = ${sqlString(sub)};`
    : `INSERT INTO plus_entitlements (google_sub, plan_status, plus_expires_at, ai_daily_count, ai_daily_date, ai_total_count, activated_by, note, updated_at) VALUES (${sqlString(sub)}, 'plus', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+${opts.days} days'), 0, NULL, 0, ${sqlString(opts.by)}, ${sqlString(opts.note)}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(google_sub) DO UPDATE SET plan_status = 'plus', plus_expires_at = CASE WHEN plus_entitlements.plus_expires_at IS NOT NULL AND julianday(plus_entitlements.plus_expires_at) > julianday('now') THEN strftime('%Y-%m-%dT%H:%M:%fZ', plus_entitlements.plus_expires_at, '+${opts.days} days') ELSE strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+${opts.days} days') END, activated_by = excluded.activated_by, note = excluded.note, updated_at = excluded.updated_at;`;

  runD1(dbName, envFlag, sql, { dryRun: opts.dryRun });
  if (!opts.dryRun) {
    const verify = runD1(dbName, envFlag, readSql);
    console.log(`\nUpdated ${dbName} (${opts.env}):`);
    console.log(JSON.stringify(verify?.[0]?.results || [], null, 2));
  }
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
