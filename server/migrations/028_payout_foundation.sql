-- Payout requests are separate from collections and reserve merchant funds
-- until a signed provider outcome releases or settles the reservation.
ALTER TABLE ledger_accounts DROP CONSTRAINT IF EXISTS ledger_accounts_code_check;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_code_check
  CHECK (code IN (
    'PROVIDER_CLEARING','MERCHANT_PAYABLE','PLATFORM_FEE_REVENUE','TAX_PAYABLE',
    'REFUND_CLEARING','SUSPENSE','MERCHANT_PAYOUT_PENDING','PLATFORM_PROVIDER_EXPENSE'
  ));

CREATE TABLE payouts (
  id text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchants(id),
  reference text NOT NULL UNIQUE,
  source_reference_number text NOT NULL UNIQUE,
  provider_transaction_reference text UNIQUE,
  provider text NOT NULL CHECK (provider='onekhusa'),
  connector_id integer NOT NULL CHECK (connector_id > 0),
  connector_type text NOT NULL CHECK (connector_type IN ('MOBILE_MONEY','BANK')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  provider_fee_minor bigint NOT NULL DEFAULT 0 CHECK (provider_fee_minor >= 0),
  currency char(3) NOT NULL CHECK (currency='MWK'),
  beneficiary_name text NOT NULL,
  beneficiary_account_ciphertext text NOT NULL,
  beneficiary_account_masked text NOT NULL,
  description text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'PENDING_APPROVAL','SUBMITTING','PROVIDER_PENDING_REVIEW',
    'PROVIDER_PENDING_APPROVAL','PROCESSING','UNCERTAIN','SUCCEEDED',
    'FAILED','REJECTED','REVERSED'
  )),
  provider_response_code text,
  provider_status_code text,
  failure_code text,
  requested_by text NOT NULL REFERENCES users(id),
  requested_by_email text NOT NULL,
  approved_by text REFERENCES users(id),
  reviewed_by text REFERENCES users(id),
  provider_approved_by text REFERENCES users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by),
  CHECK (provider_approved_by IS NULL OR provider_approved_by <> requested_by),
  CHECK (provider_approved_by IS NULL OR reviewed_by IS NULL OR provider_approved_by <> reviewed_by)
);

CREATE INDEX payouts_merchant_history_idx ON payouts(merchant_id,requested_at DESC,id DESC);
CREATE INDEX payouts_pending_recovery_idx ON payouts(provider,status,updated_at)
  WHERE status IN ('SUBMITTING','PROCESSING','UNCERTAIN','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL');

CREATE TABLE payout_events (
  id text PRIMARY KEY,
  payout_id text NOT NULL REFERENCES payouts(id),
  merchant_id text NOT NULL REFERENCES merchants(id),
  actor_id text REFERENCES users(id),
  event_type text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payout_events_history_idx ON payout_events(payout_id,occurred_at,id);

CREATE FUNCTION reject_payout_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'payout events are append-only' USING ERRCODE='55000'; END $$;
CREATE TRIGGER payout_events_immutable BEFORE UPDATE OR DELETE ON payout_events
  FOR EACH ROW EXECUTE FUNCTION reject_payout_event_mutation();

CREATE TABLE payout_webhook_receipts (
  id text PRIMARY KEY,
  provider text NOT NULL CHECK(provider='onekhusa'),
  provider_event_id text NOT NULL,
  event_type text NOT NULL CHECK(event_type IN ('payout.success','payout.failed','payout.reversed')),
  payload_hash char(64) NOT NULL,
  signature_verified boolean NOT NULL,
  processing_status text NOT NULL CHECK(processing_status IN ('RECEIVED','PROCESSED','FAILED','SUSPICIOUS')),
  source_reference_number text,
  provider_transaction_reference text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  failure_code text,
  UNIQUE(provider,provider_event_id)
);
CREATE INDEX payout_webhook_receipts_reference_idx
  ON payout_webhook_receipts(provider_transaction_reference,received_at DESC);

-- Payout permission is granted narrowly to Owners by default. Finance may
-- request payouts; an independent approver must be explicitly assigned.
UPDATE merchant_roles SET permissions=(SELECT array_agg(DISTINCT p ORDER BY p)
  FROM unnest(permissions || ARRAY['payouts:read','payouts:request','payouts:approve','payouts:review']::text[]) p)
WHERE normalized_name='owner';
UPDATE merchant_roles SET permissions=(SELECT array_agg(DISTINCT p ORDER BY p)
  FROM unnest(permissions || ARRAY['payouts:read','payouts:request']::text[]) p)
WHERE normalized_name='finance';

ALTER TABLE api_keys DROP CONSTRAINT api_keys_scopes_check;
ALTER TABLE api_keys ADD CONSTRAINT api_keys_scopes_check
  CHECK (scopes <@ ARRAY['payments:read','disputes.read','disputes.respond','disputes.evidence.create','payouts:request']::text[]);

ALTER TABLE merchant_webhook_endpoints DROP CONSTRAINT merchant_webhook_endpoints_event_types_check;
ALTER TABLE merchant_webhook_endpoints ADD CONSTRAINT merchant_webhook_endpoints_event_types_check
  CHECK (event_types <@ ARRAY[
    'payment.processing','payment.succeeded','payment.failed','payment.refunded',
    'payout.requested','payout.processing','payout.succeeded','payout.failed','payout.rejected','payout.reversed',
    'refund.pending_approval','refund.approved','refund.rejected'
  ]::text[]);

ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_category_check;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_category_check
  CHECK (category IN ('SECURITY','PAYMENT','PAYOUT','REFUND','SETTLEMENT','RECONCILIATION','COMPLIANCE','ONBOARDING','SUPPORT','DISPUTE','TEAM_ACCESS','SYSTEM'));
ALTER TABLE notifications DROP CONSTRAINT notifications_category_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_category_check
  CHECK (category IN ('SECURITY','PAYMENT','PAYOUT','REFUND','SETTLEMENT','RECONCILIATION','COMPLIANCE','ONBOARDING','SUPPORT','DISPUTE','TEAM_ACCESS','SYSTEM'));
INSERT INTO notification_templates(template_key,version,category,channel,audience_type,subject_template,body_template,required_variables)
VALUES ('event.payout',1,'PAYOUT','IN_APP','MERCHANT_USER','Payout update','An update is available for payout {{entityId}}.','{entityId,entityType}');

UPDATE users SET permissions=(SELECT array_agg(DISTINCT p ORDER BY p)
  FROM unnest(permissions || ARRAY['platform.payouts.read']::text[]) p)
WHERE staff_profile='FINANCE';

UPDATE merchant_roles SET permissions=(SELECT array_agg(DISTINCT p ORDER BY p)
  FROM unnest(permissions || ARRAY['notifications.read']::text[]) p)
WHERE normalized_name IN ('owner','administrator','finance','support');
