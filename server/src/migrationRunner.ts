import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Db } from './db.js';
import { transaction } from './db.js';

export const EXPECTED_MIGRATIONS = [
  '001_initial.sql',
  '002_refund_decisions.sql',
  '003_refund_decider.sql',
  '004_provider_webhooks.sql',
  '005_ledger_outbox.sql',
  '006_developer_platform.sql',
  '007_security_hardening.sql',
  '008_reconciliation_settlement.sql',
  '009_reporting_operations.sql',
  '010_team_access_security.sql',
  '011_merchant_onboarding_compliance.sql',
  '012_platform_administration_support.sql',
  '013_disputes_chargebacks.sql',
  '014_notifications_communications.sql',
  '015_production_readiness_observability.sql',
  '016_registration_email_otp.sql',
  '017_team_member_created_at.sql',
  '018_support_case_management.sql',
  '019_registration_email_delivery.sql',
  '020_secure_onboarding_evidence.sql',
  '021_staff_portal_access.sql',
  '022_flutterwave_scan_to_pay.sql',
  '023_payment_recovery.sql',
  '024_provider_reversal_webhook.sql',
  '025_staff_email_mfa.sql',
  '026_kyc_kyb_evidence_review.sql',
  '027_append_only_audit_truncate.sql',
  '028_payout_foundation.sql',
  '029_payout_pricing_beneficiaries.sql',
] as const;

export async function applyMigrations(db: Db, directory = resolve('migrations')) {
  const names = (await readdir(directory)).filter(x => x.endsWith('.sql')).sort();
  if (JSON.stringify(names) !== JSON.stringify(EXPECTED_MIGRATIONS))
    throw new Error(`Expected migrations ${EXPECTED_MIGRATIONS.join(', ')}, found ${names.join(', ')}`);
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY,checksum char(64),applied_at timestamptz NOT NULL DEFAULT now())`);
  await db.query(`ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum char(64)`);
  let applied = 0;
  for (const name of names) {
    const sql = await readFile(resolve(directory, name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    await transaction(db, async client => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('giantpay_migrations'))`);
      const existing = await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name]);
      if (existing.rowCount) {
        if (existing.rows[0].checksum && existing.rows[0].checksum !== checksum)
          throw new Error(`Applied migration changed: ${name}`);
        if (!existing.rows[0].checksum)
          await client.query('UPDATE schema_migrations SET checksum=$2 WHERE name=$1', [name, checksum]);
        return;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [name, checksum]);
      applied++;
    });
  }
  return applied;
}
