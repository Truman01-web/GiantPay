ALTER TABLE onboarding_applications
  ADD CONSTRAINT onboarding_applications_merchant_id_id_unique UNIQUE (merchant_id,id),
  ADD COLUMN verification_type text NOT NULL DEFAULT 'KYB'
    CHECK (verification_type IN ('KYC','KYB'));

ALTER TABLE onboarding_evidence
  ADD COLUMN scan_started_at timestamptz,
  ADD COLUMN scan_completed_at timestamptz;

UPDATE onboarding_evidence
   SET scan_started_at=CASE WHEN scan_state IN ('SCANNING','CLEAN','REJECTED','FAILED') THEN coalesce(scanned_at,created_at) ELSE NULL END,
       scan_completed_at=CASE WHEN scan_state IN ('CLEAN','REJECTED','FAILED') THEN coalesce(scanned_at,updated_at,created_at) ELSE NULL END;

ALTER TABLE onboarding_evidence
  ADD CONSTRAINT onboarding_evidence_scan_timestamps CHECK (
    (scan_completed_at IS NULL OR scan_started_at IS NULL OR scan_completed_at>=scan_started_at)
    AND (scan_state<>'SCANNING' OR (scan_started_at IS NOT NULL AND scan_completed_at IS NULL))
    AND (scan_state NOT IN ('CLEAN','REJECTED','FAILED') OR scan_completed_at IS NOT NULL)
  );

ALTER TABLE onboarding_evidence
  DROP CONSTRAINT onboarding_evidence_category_check,
  ADD CONSTRAINT onboarding_evidence_category_check CHECK (category IN (
    'BUSINESS_REGISTRATION','TAX_REGISTRATION','DIRECTOR_IDENTIFICATION',
    'BENEFICIAL_OWNER_IDENTIFICATION','ADDRESS','BANK_ACCOUNT',
    'ADDITIONAL_COMPLIANCE','IDENTITY_DOCUMENT','PROOF_OF_ADDRESS'
  )),
  ADD COLUMN verification_type text NOT NULL DEFAULT 'KYB'
    CHECK (verification_type IN ('KYC','KYB')),
  ADD COLUMN review_state text NOT NULL DEFAULT 'NOT_READY'
    CHECK (review_state IN ('NOT_READY','PENDING_REVIEW','APPROVED','REJECTED','REUPLOAD_REQUIRED')),
  ADD COLUMN review_started_by text REFERENCES users(id),
  ADD COLUMN review_started_at timestamptz,
  ADD CONSTRAINT onboarding_evidence_merchant_application_id_unique UNIQUE (merchant_id,application_id,id),
  ADD CONSTRAINT onboarding_evidence_review_consistency CHECK (
    (review_state='NOT_READY' AND review_started_by IS NULL AND review_started_at IS NULL)
    OR (review_state='PENDING_REVIEW' AND scan_state='CLEAN' AND ((review_started_by IS NULL)=(review_started_at IS NULL)))
    OR (review_state IN ('APPROVED','REJECTED','REUPLOAD_REQUIRED') AND scan_state='CLEAN' AND review_started_by IS NOT NULL AND review_started_at IS NOT NULL)
  );

UPDATE onboarding_evidence SET review_state='PENDING_REVIEW' WHERE scan_state='CLEAN';

CREATE INDEX onboarding_evidence_review_idx
  ON onboarding_evidence(verification_type,review_state,created_at,id)
  WHERE removed_at IS NULL;

CREATE TABLE onboarding_evidence_review_events (
  id text PRIMARY KEY,
  evidence_id text NOT NULL REFERENCES onboarding_evidence(id),
  application_id text NOT NULL REFERENCES onboarding_applications(id),
  merchant_id text NOT NULL REFERENCES merchants(id),
  action text NOT NULL CHECK (action IN ('REVIEW_STARTED','APPROVED','REJECTED','REUPLOAD_REQUIRED')),
  from_state text NOT NULL CHECK (from_state IN ('NOT_READY','PENDING_REVIEW','APPROVED','REJECTED','REUPLOAD_REQUIRED')),
  to_state text NOT NULL CHECK (to_state IN ('NOT_READY','PENDING_REVIEW','APPROVED','REJECTED','REUPLOAD_REQUIRED')),
  reason text,
  actor_id text NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((action='REVIEW_STARTED' AND from_state='PENDING_REVIEW' AND to_state='PENDING_REVIEW' AND reason IS NULL)
      OR (action='APPROVED' AND from_state='PENDING_REVIEW' AND to_state='APPROVED' AND reason IS NOT NULL AND length(trim(reason))>=10)
      OR (action='REJECTED' AND from_state='PENDING_REVIEW' AND to_state='REJECTED' AND reason IS NOT NULL AND length(trim(reason))>=10)
      OR (action='REUPLOAD_REQUIRED' AND from_state='PENDING_REVIEW' AND to_state='REUPLOAD_REQUIRED' AND reason IS NOT NULL AND length(trim(reason))>=10))
  ,FOREIGN KEY (merchant_id,application_id) REFERENCES onboarding_applications(merchant_id,id)
  ,FOREIGN KEY (merchant_id,application_id,evidence_id) REFERENCES onboarding_evidence(merchant_id,application_id,id)
);

CREATE INDEX onboarding_evidence_review_history_idx
  ON onboarding_evidence_review_events(evidence_id,occurred_at,id);

CREATE FUNCTION onboarding_evidence_queue_clean() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.scan_state='SCANNING' AND NEW.scan_state='CLEAN' AND OLD.review_state='NOT_READY' THEN
    NEW.review_state='PENDING_REVIEW';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER onboarding_evidence_z_queue_clean
  BEFORE UPDATE OF scan_state ON onboarding_evidence
  FOR EACH ROW EXECUTE FUNCTION onboarding_evidence_queue_clean();

CREATE FUNCTION onboarding_validate_evidence_review_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE requested_action text; actor text;
BEGIN
  IF OLD.review_state IS DISTINCT FROM NEW.review_state THEN
    IF NOT (OLD.review_state='NOT_READY' AND NEW.review_state='PENDING_REVIEW' AND OLD.scan_state='SCANNING' AND NEW.scan_state='CLEAN') THEN
      requested_action:=current_setting('giantpay.evidence_review_action',true);
      actor:=current_setting('giantpay.evidence_review_actor',true);
      IF NOT coalesce((OLD.review_state='PENDING_REVIEW' AND NEW.review_state IN ('APPROVED','REJECTED','REUPLOAD_REQUIRED')
          AND OLD.scan_state='CLEAN' AND NEW.scan_state='CLEAN' AND NEW.review_started_by IS NOT NULL
          AND requested_action=NEW.review_state AND actor IS NOT NULL
          AND (NEW.review_state<>'APPROVED' OR actor<>NEW.review_started_by)),false) THEN
        RAISE EXCEPTION 'invalid onboarding evidence review transition' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  IF OLD.review_started_by IS DISTINCT FROM NEW.review_started_by OR OLD.review_started_at IS DISTINCT FROM NEW.review_started_at THEN
    requested_action:=current_setting('giantpay.evidence_review_action',true);
    actor:=current_setting('giantpay.evidence_review_actor',true);
    IF NOT coalesce((OLD.review_started_by IS NULL AND OLD.review_started_at IS NULL AND NEW.review_state='PENDING_REVIEW'
        AND NEW.review_started_by=actor AND NEW.review_started_at IS NOT NULL AND requested_action='REVIEW_STARTED'),false) THEN
      RAISE EXCEPTION 'invalid onboarding evidence review initiation' USING ERRCODE='23514';
    END IF;
  END IF;
  IF OLD.review_state IS DISTINCT FROM NEW.review_state OR OLD.review_started_by IS DISTINCT FROM NEW.review_started_by OR OLD.review_started_at IS DISTINCT FROM NEW.review_started_at THEN
    NEW.updated_at=now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER onboarding_evidence_zz_review_transition
  BEFORE UPDATE ON onboarding_evidence
  FOR EACH ROW EXECUTE FUNCTION onboarding_validate_evidence_review_transition();

DROP TRIGGER onboarding_evidence_immutable ON onboarding_evidence;
CREATE FUNCTION onboarding_protect_evidence_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state text;
BEGIN
  SELECT status INTO state FROM onboarding_applications WHERE id=OLD.application_id;
  IF TG_OP='DELETE' THEN
    IF state NOT IN ('DRAFT','INFORMATION_REQUIRED') THEN RAISE EXCEPTION 'submitted onboarding evidence is immutable' USING ERRCODE='55000'; END IF;
    RETURN OLD;
  END IF;
  IF state NOT IN ('DRAFT','INFORMATION_REQUIRED') AND
     (to_jsonb(NEW)-ARRAY['review_state','review_started_by','review_started_at','updated_at']) IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['review_state','review_started_by','review_started_at','updated_at']) THEN
    RAISE EXCEPTION 'submitted onboarding evidence metadata is immutable' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER onboarding_evidence_immutable
  BEFORE UPDATE OR DELETE ON onboarding_evidence
  FOR EACH ROW EXECUTE FUNCTION onboarding_protect_evidence_metadata();

CREATE FUNCTION onboarding_evidence_review_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  RAISE EXCEPTION 'onboarding evidence review history is append-only';
END $$;
CREATE TRIGGER onboarding_evidence_review_events_append_only
  BEFORE UPDATE OR DELETE ON onboarding_evidence_review_events
  FOR EACH STATEMENT EXECUTE FUNCTION onboarding_evidence_review_append_only();

COMMENT ON COLUMN onboarding_evidence.verification_type IS 'KYC individual or KYB business evidence classification.';
COMMENT ON COLUMN onboarding_evidence.review_state IS 'A clean scan is required before staff review or approval.';

CREATE FUNCTION onboarding_assert_evidence_verification_type() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE actual text; BEGIN
  SELECT verification_type INTO actual FROM onboarding_applications WHERE id=NEW.application_id AND merchant_id=NEW.merchant_id;
  IF actual IS NULL OR actual<>NEW.verification_type THEN RAISE EXCEPTION 'evidence verification type mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER onboarding_evidence_verification_type
  BEFORE INSERT OR UPDATE OF application_id,merchant_id,verification_type ON onboarding_evidence
  FOR EACH ROW EXECUTE FUNCTION onboarding_assert_evidence_verification_type();

CREATE FUNCTION onboarding_lock_verification_type_with_evidence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.verification_type IS DISTINCT FROM NEW.verification_type AND EXISTS(SELECT 1 FROM onboarding_evidence WHERE application_id=OLD.id) THEN
    RAISE EXCEPTION 'verification type cannot change after evidence upload' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER onboarding_verification_type_immutable_after_evidence
  BEFORE UPDATE OF verification_type ON onboarding_applications
  FOR EACH ROW EXECUTE FUNCTION onboarding_lock_verification_type_with_evidence();
