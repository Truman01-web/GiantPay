CREATE FUNCTION giantpay_reject_audit_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit history is append-only' USING ERRCODE='55000';
END $$;

CREATE TRIGGER audit_events_reject_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION giantpay_reject_audit_truncate();

CREATE TRIGGER onboarding_evidence_review_events_reject_truncate
  BEFORE TRUNCATE ON onboarding_evidence_review_events
  FOR EACH STATEMENT EXECUTE FUNCTION giantpay_reject_audit_truncate();

REVOKE UPDATE, DELETE, TRUNCATE ON audit_events, onboarding_evidence_review_events FROM PUBLIC;
