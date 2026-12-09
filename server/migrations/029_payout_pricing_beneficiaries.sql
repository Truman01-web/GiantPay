-- Persist the merchant tariff that was quoted and reserve it with the payout.
ALTER TABLE payouts
  ADD COLUMN merchant_fee_minor bigint NOT NULL DEFAULT 0 CHECK (merchant_fee_minor >= 0),
  ADD COLUMN fee_basis_points integer NOT NULL DEFAULT 0 CHECK (fee_basis_points BETWEEN 0 AND 10000),
  ADD COLUMN fee_fixed_minor bigint NOT NULL DEFAULT 0 CHECK (fee_fixed_minor >= 0),
  ADD COLUMN provider_fee_deduction_rule text CHECK (provider_fee_deduction_rule IN ('CC','CM')),
  ADD COLUMN beneficiary_id text;
ALTER TABLE payouts
  ADD COLUMN recovery_attempt_count integer NOT NULL DEFAULT 0 CHECK (recovery_attempt_count >= 0),
  ADD COLUMN recovery_next_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN recovery_lease_token text,
  ADD COLUMN recovery_lease_until timestamptz,
  ADD COLUMN recovery_last_error text;
CREATE INDEX payouts_recovery_due_idx ON payouts(recovery_next_at,updated_at)
  WHERE status IN ('SUBMITTING','PROCESSING','UNCERTAIN','PROVIDER_PENDING_REVIEW','PROVIDER_PENDING_APPROVAL');

CREATE TABLE payout_beneficiaries (
  id text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchants(id),
  connector_id integer NOT NULL CHECK (connector_id > 0),
  connector_type text NOT NULL CHECK (connector_type IN ('MOBILE_MONEY','BANK')),
  beneficiary_name text NOT NULL,
  account_ciphertext text NOT NULL,
  account_fingerprint char(64) NOT NULL,
  account_masked text NOT NULL,
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (merchant_id, connector_id, account_fingerprint)
);
CREATE INDEX payout_beneficiaries_merchant_idx
  ON payout_beneficiaries(merchant_id, created_at DESC, id)
  WHERE deleted_at IS NULL;
ALTER TABLE payouts ADD CONSTRAINT payouts_beneficiary_fk
  FOREIGN KEY (beneficiary_id) REFERENCES payout_beneficiaries(id);
